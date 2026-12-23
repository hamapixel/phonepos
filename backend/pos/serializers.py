from rest_framework import serializers
from django.db.models import DecimalField, F, Q, Sum
from .models import Product, PhoneUnit, Client, Sale, SaleLine, Payment, ShopSettings, validate_imei
from .permissions import is_owner


class ProductSerializer(serializers.ModelSerializer):
    available_quantity = serializers.SerializerMethodField()

    class Meta:
        model = Product
        fields = ['id', 'kind', 'name', 'brand', 'model', 'storage', 'color', 'condition', 'barcode',
                  'purchase_price', 'sale_price', 'stock_quantity', 'min_stock', 'active', 'available_quantity']
        read_only_fields = ['available_quantity']

    def get_available_quantity(self, obj):
        if obj.kind == 'accessory':
            return obj.stock_quantity
        return obj.units.filter(status='available').count()

    def get_fields(self):
        fields = super().get_fields()
        req = self.context.get('request')
        if req and not is_owner(req.user):
            fields.pop('purchase_price', None)
        if self.instance is not None:
            fields['stock_quantity'].read_only = True  # all adjustments must be logged
        return fields

    def validate(self, attrs):
        kind = attrs.get('kind', getattr(self.instance, 'kind', ''))
        if kind == 'phone' and attrs.get('stock_quantity', 0):
            raise serializers.ValidationError({'stock_quantity': 'Un téléphone se stocke par IMEI.'})
        if self.instance and self.instance.kind != kind:
            raise serializers.ValidationError({'kind': 'Impossible de changer le type après création.'})
        if (self.instance and kind == 'phone' and 'condition' in attrs
                and attrs['condition'] != self.instance.condition
                and self.instance.units.exists()):
            raise serializers.ValidationError({'condition':
                'État verrouillé : des IMEI existent déjà pour ce modèle. Créez une autre référence.'})
        for field in ('sale_price', 'purchase_price'):
            if field in attrs and attrs[field] < 0:
                raise serializers.ValidationError({field: 'Un prix doit être positif.'})
        return attrs


class PhoneUnitSerializer(serializers.ModelSerializer):
    product_name = serializers.CharField(source='product.name', read_only=True)
    condition = serializers.CharField(source='product.condition', read_only=True)

    class Meta:
        model = PhoneUnit
        fields = ['id', 'product', 'product_name', 'condition', 'imei1', 'imei2', 'status', 'battery_health',
                  'original_screen', 'inspection_notes', 'inspection_passed', 'inspected_at']
        read_only_fields = ['status', 'inspection_passed', 'inspected_at', 'battery_health', 'original_screen', 'inspection_notes']

    def validate(self, attrs):
        product = attrs.get('product', getattr(self.instance, 'product', None))
        if product and product.kind != 'phone':
            raise serializers.ValidationError('Seuls les téléphones portent des IMEI.')
        imeis = [attrs.get('imei1', getattr(self.instance, 'imei1', None)), attrs.get('imei2', getattr(self.instance, 'imei2', None))]
        for value in filter(None, imeis):
            try:
                validate_imei(value)
            except Exception as exc:
                raise serializers.ValidationError({'imei1': str(exc)}) from exc
        if imeis[0] and imeis[0] == imeis[1]:
            raise serializers.ValidationError('Les IMEI 1 et 2 sont identiques.')
        from django.db.models import Q
        q = PhoneUnit.objects.exclude(pk=getattr(self.instance, 'pk', None)).filter(Q(imei1__in=imeis) | Q(imei2__in=imeis))
        if q.exists():
            raise serializers.ValidationError('Cet IMEI existe déjà.')
        return attrs

    def create(self, validated_data):
        obj = PhoneUnit(**validated_data)
        if obj.product.condition == 'new':
            obj.status = 'available'
            obj.inspection_passed = True
        obj.full_clean()
        obj.save()
        return obj


class ClientSerializer(serializers.ModelSerializer):
    debt_total = serializers.SerializerMethodField()
    unpaid_invoices = serializers.SerializerMethodField()

    def get_debt_total(self, obj):
        return sum(s.balance for s in obj.sales.all() if s.status == 'confirmed')

    def get_unpaid_invoices(self, obj):
        return [{'number': s.invoice_number, 'balance': int(s.balance)}
                for s in obj.sales.all() if s.status == 'confirmed' and s.balance > 0]

    class Meta:
        model = Client
        fields = ['id', 'name', 'phone', 'address', 'debt_total', 'unpaid_invoices']
        read_only_fields = ['debt_total', 'unpaid_invoices']


class PaymentSerializer(serializers.ModelSerializer):
    received_by_name = serializers.CharField(source='received_by.username', read_only=True)

    class Meta:
        model = Payment
        fields = ['id', 'amount', 'method', 'received_at', 'received_by_name']


class SaleLineSerializer(serializers.ModelSerializer):
    class Meta:
        model = SaleLine
        fields = ['description', 'imei', 'condition', 'quantity', 'unit_price', 'line_total']


class SaleSerializer(serializers.ModelSerializer):
    lines = SaleLineSerializer(many=True, read_only=True)
    payments = PaymentSerializer(many=True, read_only=True)
    balance = serializers.DecimalField(max_digits=13, decimal_places=0, read_only=True)
    client_name = serializers.CharField(source='client.name', read_only=True, default='Client comptoir')
    cashier_name = serializers.CharField(source='cashier.username', read_only=True)

    class Meta:
        model = Sale
        fields = ['id', 'invoice_number', 'client', 'client_name', 'cashier_name', 'subtotal', 'discount',
                  'total', 'amount_paid', 'balance', 'status', 'created_at', 'lines', 'payments']


class ShopSerializer(serializers.ModelSerializer):
    class Meta:
        model = ShopSettings
        fields = ['name', 'phone', 'address', 'footer', 'logo']


class AccountProfileSerializer(serializers.Serializer):
    first_name = serializers.CharField(max_length=150, allow_blank=True, required=False, trim_whitespace=True)
    last_name = serializers.CharField(max_length=150, allow_blank=True, required=False, trim_whitespace=True)
    email = serializers.EmailField(allow_blank=True, required=False)
    phone = serializers.CharField(max_length=30, allow_blank=True, required=False, trim_whitespace=True)
    photo = serializers.ImageField(required=False)

    def validate_photo(self, photo):
        if photo.size > 2 * 1024 * 1024:
            raise serializers.ValidationError('Photo trop volumineuse (2 Mo maximum).')
        if photo.content_type not in ('image/jpeg', 'image/png', 'image/webp'):
            raise serializers.ValidationError('Utilisez une image JPG, PNG ou WebP.')
        return photo


class PasswordChangeSerializer(serializers.Serializer):
    current_password = serializers.CharField(write_only=True, allow_blank=False)
    new_password = serializers.CharField(write_only=True, allow_blank=False)
    confirm_password = serializers.CharField(write_only=True, allow_blank=False)
