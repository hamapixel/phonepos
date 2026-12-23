import uuid
from decimal import Decimal
from django.contrib.auth import authenticate, password_validation
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.core.paginator import Paginator, EmptyPage
from django.db.models import F, Q, Sum, Count, DecimalField
from django.db.models.functions import Coalesce
from django.utils import timezone
from rest_framework import status
from rest_framework.authtoken.models import Token
from rest_framework.exceptions import ValidationError, PermissionDenied
from rest_framework.generics import ListCreateAPIView, RetrieveUpdateAPIView, RetrieveAPIView
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.parsers import JSONParser, MultiPartParser, FormParser
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView
from .models import Client, Payment, PhoneUnit, Product, Sale, ShopSettings, StockMovement, UserProfile
from .permissions import OwnerOnly, SellerOrOwner, is_owner
from .serializers import ClientSerializer, PhoneUnitSerializer, ProductSerializer, SaleSerializer, ShopSerializer, AccountProfileSerializer, PasswordChangeSerializer
from .services import make_sale, money, record_payment


class HealthView(APIView):
    permission_classes = [AllowAny]
    def get(self, request):
        return Response({'status': 'ok'})


def current_user_data(user):
    profile = getattr(user, 'pos_profile', None)
    return {
        'id': user.pk,
        'username': user.username,
        'role': 'owner' if user.is_superuser else (profile.role if profile else 'unassigned'),
        'first_name': user.first_name,
        'last_name': user.last_name,
        'email': user.email,
        'phone': profile.phone if profile else '',
        'photo': profile.photo.url if profile and profile.photo else None,
    }


class LoginView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'login'

    def post(self, request):
        user = authenticate(username=request.data.get('username', ''), password=request.data.get('password', ''))
        if not user or not user.is_active:
            return Response({'detail': 'Identifiants incorrects.'}, status=400)
        token, _ = Token.objects.get_or_create(user=user)
        return Response({'token': token.key, 'user': current_user_data(user)})


class MeView(APIView):
    permission_classes = [IsAuthenticated]
    parser_classes = [JSONParser, MultiPartParser, FormParser]

    def get(self, request):
        return Response(current_user_data(request.user))

    def patch(self, request):
        serializer = AccountProfileSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        user = request.user
        profile, _ = UserProfile.objects.get_or_create(user=user)
        user_fields = []
        for field in ('first_name', 'last_name', 'email'):
            if field in data:
                setattr(user, field, data[field])
                user_fields.append(field)
        if user_fields:
            user.save(update_fields=user_fields)
        profile_fields = []
        for field in ('phone', 'photo'):
            if field in data:
                setattr(profile, field, data[field])
                profile_fields.append(field)
        if profile_fields:
            profile.save(update_fields=profile_fields)
        return Response(current_user_data(user))


class ChangePasswordView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'login'

    def post(self, request):
        serializer = PasswordChangeSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        user = request.user
        if not user.check_password(data['current_password']):
            raise ValidationError({'current_password': 'Mot de passe actuel incorrect.'})
        if data['new_password'] != data['confirm_password']:
            raise ValidationError({'confirm_password': 'Les nouveaux mots de passe sont différents.'})
        if data['new_password'] == data['current_password']:
            raise ValidationError({'new_password': 'Choisissez un nouveau mot de passe différent.'})
        try:
            password_validation.validate_password(data['new_password'], user=user)
        except DjangoValidationError as exc:
            raise ValidationError({'new_password': list(exc.messages)}) from exc
        user.set_password(data['new_password'])
        user.save(update_fields=['password'])
        # Invalidate all existing token-based sessions after a password change.
        Token.objects.filter(user=user).delete()
        return Response({'detail': 'Mot de passe modifié. Reconnectez-vous.'})


class ProductListCreateView(ListCreateAPIView):
    serializer_class = ProductSerializer
    def get_queryset(self):
        qs = Product.objects.order_by('-id')
        q = self.request.query_params.get('q', '').strip()
        if q:
            qs = qs.filter(Q(name__icontains=q) | Q(brand__icontains=q) | Q(model__icontains=q) | Q(barcode__icontains=q))
        return qs
    def get_permissions(self):
        return [OwnerOnly() if self.request.method == 'POST' else SellerOrOwner()]
    def perform_create(self, serializer):
        obj = serializer.save()
        if obj.kind == 'accessory' and obj.stock_quantity:
            StockMovement.objects.create(product=obj, delta=obj.stock_quantity, reason='Stock initial', actor=self.request.user)


class ProductDetailView(RetrieveUpdateAPIView):
    queryset = Product.objects.all()
    serializer_class = ProductSerializer
    def get_permissions(self):
        return [OwnerOnly() if self.request.method != 'GET' else SellerOrOwner()]


class StockAdjustView(APIView):
    permission_classes = [OwnerOnly]
    def post(self, request, pk):
        try:
            delta = int(request.data.get('delta'))
        except (TypeError, ValueError) as exc:
            raise ValidationError({'delta': 'Quantité entière obligatoire.'}) from exc
        if delta == 0 or abs(delta) > 1000000:
            raise ValidationError({'delta': 'Quantité hors limites.'})
        reason = str(request.data.get('reason', '')).strip()
        if len(reason) < 3 or len(reason) > 200:
            raise ValidationError({'reason': 'Motif de 3 à 200 caractères requis.'})
        with transaction.atomic():
            obj = Product.objects.select_for_update().filter(pk=pk, kind='accessory').first()
            if not obj:
                raise ValidationError('Accessoire introuvable.')
            if obj.stock_quantity + delta < 0:
                raise ValidationError('Stock insuffisant.')
            obj.stock_quantity = F('stock_quantity') + delta
            obj.save(update_fields=['stock_quantity'])
            StockMovement.objects.create(product=obj, delta=delta, reason=reason, actor=request.user)
            obj.refresh_from_db()
        return Response({'id': obj.pk, 'stock_quantity': obj.stock_quantity})


class PhoneListCreateView(ListCreateAPIView):
    serializer_class = PhoneUnitSerializer
    def get_queryset(self):
        qs = PhoneUnit.objects.select_related('product').order_by('-id')
        q = self.request.query_params.get('q', '').strip()
        if q:
            qs = qs.filter(Q(imei1__icontains=q) | Q(imei2__icontains=q) | Q(product__name__icontains=q))
        return qs
    def get_permissions(self):
        return [OwnerOnly() if self.request.method == 'POST' else SellerOrOwner()]


class InspectView(APIView):
    permission_classes = [OwnerOnly]
    def post(self, request, pk):
        with transaction.atomic():
            unit = PhoneUnit.objects.select_for_update().select_related('product').filter(pk=pk).first()
            if not unit:
                raise ValidationError('Téléphone introuvable.')
            if unit.status != 'inspection':
                raise ValidationError('Ce téléphone n’est pas en attente d’inspection.')
            try:
                battery = int(request.data.get('battery_health'))
            except (TypeError, ValueError) as exc:
                raise ValidationError({'battery_health': 'Pourcentage obligatoire.'}) from exc
            if not 0 <= battery <= 100:
                raise ValidationError({'battery_health': 'Entre 0 et 100.'})
            if not isinstance(request.data.get('original_screen'), bool):
                raise ValidationError({'original_screen': 'Confirmer si l’écran est original.'})
            notes = str(request.data.get('inspection_notes', '')).strip()
            if len(notes) > 2000:
                raise ValidationError({'inspection_notes': 'Notes trop longues.'})
            unit.battery_health = battery
            unit.original_screen = request.data['original_screen']
            unit.inspection_notes = notes
            unit.inspected_by = request.user
            unit.inspected_at = timezone.now()
            unit.inspection_passed = True
            unit.status = 'available'
            unit.full_clean()
            unit.save()
        return Response(PhoneUnitSerializer(unit).data)


class ClientListCreateView(ListCreateAPIView):
    serializer_class = ClientSerializer
    permission_classes = [SellerOrOwner]
    queryset = Client.objects.prefetch_related('sales').order_by('-id')
    def get_queryset(self):
        qs = super().get_queryset()
        q = self.request.query_params.get('q', '').strip()
        return qs.filter(Q(name__icontains=q) | Q(phone__icontains=q)) if q else qs


class ClientAccountView(APIView):
    """Invoice-specific receivables and complete payment history for one client."""
    permission_classes = [SellerOrOwner]

    def get(self, request, pk):
        client = Client.objects.filter(pk=pk).first()
        if not client:
            raise ValidationError({'client': 'Client introuvable.'})
        all_sales = Sale.objects.filter(client=client, status='confirmed')
        # Compute the whole account balance BEFORE search/pagination.
        totals = all_sales.aggregate(total=Coalesce(Sum('total'), Decimal('0'),
                                                       output_field=DecimalField()),
                                     paid=Coalesce(Sum('amount_paid'), Decimal('0'),
                                                      output_field=DecimalField()))
        all_due = totals['total'] - totals['paid']
        unpaid_count = all_sales.filter(amount_paid__lt=F('total')).count()
        invoices = all_sales.select_related('client', 'cashier').prefetch_related(
            'lines', 'payments__received_by').order_by('-created_at', '-pk')
        status_filter = request.query_params.get('status', 'all')
        if status_filter == 'unpaid':
            invoices = invoices.filter(amount_paid__lt=F('total'))
        elif status_filter != 'all':
            raise ValidationError({'status': 'Filtre inconnu.'})
        query = request.query_params.get('q', '').strip()[:100]
        if query:
            invoices = invoices.filter(Q(invoice_number__icontains=query) |
                                       Q(lines__description__icontains=query)).distinct()
        try:
            page_number = int(request.query_params.get('page', '1'))
        except (TypeError, ValueError) as exc:
            raise ValidationError({'page': 'Numéro de page invalide.'}) from exc
        if page_number < 1:
            raise ValidationError({'page': 'Numéro de page invalide.'})
        paginator = Paginator(invoices, 10)
        try:
            page = paginator.page(page_number)
        except EmptyPage:
            raise ValidationError({'page': 'Page introuvable.'})
        return Response({
            'client': ClientSerializer(client).data,
            'debt_total': str(all_due),
            'invoice_count': all_sales.count(),
            'unpaid_count': unpaid_count,
            'results': SaleSerializer(page.object_list, many=True).data,
            'count': paginator.count,
            'page': page_number,
            'pages': paginator.num_pages,
        })


class CatalogView(APIView):
    permission_classes = [SellerOrOwner]
    def get(self, request):
        q = request.query_params.get('q', '').strip()[:120]
        phones = PhoneUnit.objects.filter(status='available', inspection_passed=True, product__active=True).select_related('product')
        accessories = Product.objects.filter(kind='accessory', active=True, stock_quantity__gt=0)
        if q:
            phones = phones.filter(Q(imei1__icontains=q) | Q(imei2__icontains=q) | Q(product__name__icontains=q) | Q(product__brand__icontains=q) | Q(product__model__icontains=q))
            accessories = accessories.filter(Q(name__icontains=q) | Q(barcode__icontains=q) | Q(brand__icontains=q))
        results = [
            {'key': f'phone-{u.pk}', 'kind': 'phone', 'product_id': u.product_id, 'phone_unit_id': u.pk,
             'name': u.product.name, 'detail': f'{u.product.storage} · {u.product.condition} · IMEI {u.imei1}',
             'price': int(u.product.sale_price), 'stock': 1, 'code': u.imei1}
            for u in phones.order_by('-id')[:100]
        ]
        results += [
            {'key': f'accessory-{p.pk}', 'kind': 'accessory', 'product_id': p.pk, 'phone_unit_id': None,
             'name': p.name, 'detail': f'Accessoire · Stock {p.stock_quantity}', 'price': int(p.sale_price),
             'stock': p.stock_quantity, 'code': p.barcode or ''}
            for p in accessories.order_by('-id')[:100]
        ]
        return Response(results)


class SaleListCreateView(APIView):
    permission_classes = [SellerOrOwner]
    def get(self, request):
        qs = Sale.objects.select_related('client', 'cashier').prefetch_related('lines', 'payments').order_by('-id')[:100]
        return Response(SaleSerializer(qs, many=True).data)
    def post(self, request):
        sale, created = make_sale(request.data, request.user)
        sale = Sale.objects.select_related('client', 'cashier').prefetch_related('lines', 'payments').get(pk=sale.pk)
        return Response(SaleSerializer(sale).data, status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)


class OfflineSaleSyncView(APIView):
    """Synchronize provisional local sales, one server transaction per operation.

    The client must reuse each idempotency_key on retries. A rejected sale never
    decrements server stock, and is left for explicit resolution on the device.
    """
    permission_classes = [SellerOrOwner]

    def post(self, request):
        operations = request.data.get('operations') if isinstance(request.data, dict) else None
        if not isinstance(operations, list) or len(operations) == 0 or len(operations) > 20:
            raise ValidationError({'operations': 'Envoyez entre 1 et 20 ventes locales.'})

        results = []
        for operation in operations:
            if not isinstance(operation, dict):
                raise ValidationError({'operations': 'Chaque opération doit être un objet.'})
            key = operation.get('idempotency_key')
            try:
                uuid.UUID(str(key))
            except (ValueError, TypeError, AttributeError) as exc:
                raise ValidationError({'idempotency_key': 'UUID obligatoire sur chaque opération.'}) from exc

            try:
                # A changed catalogue price must not silently turn a paid local sale
                # into a different debt. The validation and stock mutations roll
                # back together when the server total differs.
                expected = money(operation.get('expected_total'), 'expected_total')
                with transaction.atomic():
                    sale, created = make_sale(operation, request.user)
                    if sale.total != expected:
                        raise ValidationError({'expected_total': 'Prix modifié depuis la vente locale. Corrigez la transaction.'})
                    sale = Sale.objects.select_related('client', 'cashier').prefetch_related('lines', 'payments').get(pk=sale.pk)
                results.append({'idempotency_key': str(key), 'state': 'accepted',
                                'replayed': not created, 'sale': SaleSerializer(sale).data})
            except (ValidationError, PermissionDenied) as exc:
                detail = exc.detail
                if isinstance(detail, dict):
                    message = '; '.join(f'{field}: {value}' for field, value in detail.items())
                elif isinstance(detail, list):
                    message = '; '.join(str(item) for item in detail)
                else:
                    message = str(detail)
                results.append({'idempotency_key': str(key), 'state': 'conflict',
                                'reason': message[:600]})
        return Response({'results': results})


class SaleDetailView(RetrieveAPIView):
    permission_classes = [SellerOrOwner]
    serializer_class = SaleSerializer
    queryset = Sale.objects.select_related('client', 'cashier').prefetch_related('lines', 'payments')


class SalePaymentView(APIView):
    permission_classes = [SellerOrOwner]
    def post(self, request, pk):
        sale = record_payment(pk, request.data.get('amount'), request.data.get('method', 'cash'), request.user)
        sale = Sale.objects.select_related('client', 'cashier').prefetch_related('lines', 'payments').get(pk=sale.pk)
        return Response(SaleSerializer(sale).data)


class DashboardView(APIView):
    permission_classes = [OwnerOnly]
    def get(self, request):
        today = timezone.localdate()
        sales = Sale.objects.filter(created_at__date=today, status='confirmed')
        collected = Payment.objects.filter(received_at__date=today).aggregate(v=Coalesce(Sum('amount'), Decimal('0'), output_field=DecimalField()))['v']
        due = Sale.objects.filter(status='confirmed').aggregate(
            v=Coalesce(Sum(F('total')-F('amount_paid')), Decimal('0'), output_field=DecimalField()))['v']
        from .models import SaleLine
        phone_count = SaleLine.objects.filter(sale__in=sales, phone_unit__isnull=False).aggregate(v=Coalesce(Sum('quantity'), 0))['v']
        return Response({'revenue_today': int(sales.aggregate(v=Coalesce(Sum('total'), Decimal('0'), output_field=DecimalField()))['v']),
            'collected_today': int(collected), 'outstanding': int(due), 'sales_count': sales.count(),
            'phones_sold_today': phone_count,
            'phones_available': PhoneUnit.objects.filter(status='available').count(),
            'accessories_low': Product.objects.filter(kind='accessory', active=True, stock_quantity__lte=F('min_stock')).count()})


class ShopView(APIView):
    permission_classes = [SellerOrOwner]
    def get(self, request):
        instance, _ = ShopSettings.objects.get_or_create(pk=1)
        return Response(ShopSerializer(instance, context={'request': request}).data)
    def patch(self, request):
        if not is_owner(request.user):
            return Response({'detail': 'Accès réservé au propriétaire.'}, status=403)
        instance, _ = ShopSettings.objects.get_or_create(pk=1)
        serializer = ShopSerializer(instance, data=request.data, partial=True, context={'request': request})
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)
