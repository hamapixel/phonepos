import uuid
from decimal import Decimal, InvalidOperation
from django.db import transaction, IntegrityError
from django.db.models import F
from rest_framework.exceptions import ValidationError, PermissionDenied
from .models import Product, PhoneUnit, Sale, SaleLine, Payment, StockMovement


def money(value, label):
    try:
        amount = Decimal(str(value))
    except (InvalidOperation, ValueError, TypeError) as exc:
        raise ValidationError({label: 'Montant invalide.'}) from exc
    if not amount.is_finite() or amount < 0 or amount != amount.to_integral_value():
        raise ValidationError({label: 'Entrez un entier positif en FCFA.'})
    if amount >= Decimal('10000000000000'):
        raise ValidationError({label: 'Montant trop élevé.'})
    return amount


def make_sale(data, user):
    try:
        key = uuid.UUID(str(data.get('idempotency_key')))
    except (TypeError, ValueError, AttributeError) as exc:
        raise ValidationError({'idempotency_key': 'Identifiant de vente UUID obligatoire.'}) from exc
    existing = Sale.objects.filter(idempotency_key=key).first()
    if existing:
        if existing.cashier_id != user.id:
            raise PermissionDenied('Cette référence appartient à une autre opération.')
        return existing, False

    raw_lines = data.get('items')
    if not isinstance(raw_lines, list) or not raw_lines:
        raise ValidationError({'items': 'Panier vide.'})
    if len(raw_lines) > 100:
        raise ValidationError({'items': 'Panier limité à 100 lignes.'})
    discount = money(data.get('discount', 0), 'discount')
    initial_payment = money(data.get('amount_paid', 0), 'amount_paid')
    method = data.get('method', 'cash')
    if method not in dict(Payment.METHOD):
        raise ValidationError({'method': 'Mode de paiement non reconnu.'})
    client_id = data.get('client') or None
    from .models import Client

    with transaction.atomic():
        # Recheck idempotency inside transaction. Duplicate key is unique at DB level as well.
        existing = Sale.objects.filter(idempotency_key=key).first()
        if existing:
            if existing.cashier_id != user.id:
                raise PermissionDenied('Cette référence appartient à une autre opération.')
            return existing, False
        client = None
        if client_id:
            client = Client.objects.filter(pk=client_id).first()
            if not client:
                raise ValidationError({'client': 'Client introuvable.'})
        validated = []
        used_units = set()
        used_accessories = set()
        subtotal = Decimal('0')
        for row in raw_lines:
            if not isinstance(row, dict):
                raise ValidationError({'items': 'Ligne non valide.'})
            product = Product.objects.select_for_update().filter(pk=row.get('product_id'), active=True).first()
            if not product:
                raise ValidationError({'items': 'Produit introuvable ou désactivé.'})
            try:
                qty = int(row.get('quantity', 1))
            except (TypeError, ValueError) as exc:
                raise ValidationError({'quantity': 'Quantité non valide.'}) from exc
            if qty < 1 or str(qty) != str(row.get('quantity', 1)):
                raise ValidationError({'quantity': 'La quantité doit être un entier positif.'})
            unit = None
            if product.kind == 'phone':
                if qty != 1:
                    raise ValidationError({'quantity': 'Un téléphone vaut une unité.'})
                unit_id = row.get('phone_unit_id')
                if unit_id in used_units:
                    raise ValidationError('Le même téléphone ne peut pas être ajouté deux fois.')
                used_units.add(unit_id)
                unit = PhoneUnit.objects.select_for_update().filter(pk=unit_id, product=product).first()
                if not unit or unit.status != 'available' or not unit.inspection_passed:
                    raise ValidationError({'items': f'{product.name} indisponible ou inspection non validée.'})
            else:
                if product.pk in used_accessories:
                    raise ValidationError('Regroupez les quantités d’un même accessoire en une ligne.')
                used_accessories.add(product.pk)
                if qty > product.stock_quantity:
                    raise ValidationError({'items': f'Stock insuffisant pour {product.name}.'})
            total_line = product.sale_price * qty
            subtotal += total_line
            validated.append((product, unit, qty, total_line))
        if discount > subtotal:
            raise ValidationError({'discount': 'La remise dépasse le sous-total.'})
        total = subtotal - discount
        if initial_payment > total:
            raise ValidationError({'amount_paid': 'Le paiement dépasse le montant dû.'})
        if initial_payment < total and not client:
            raise ValidationError({'client': 'Sélectionnez un client pour une vente partielle ou à crédit.'})
        sale = Sale.objects.create(client=client, cashier=user, subtotal=subtotal, discount=discount,
                                   total=total, amount_paid=initial_payment, idempotency_key=key)
        sale.invoice_number = f'POS-{sale.created_at:%Y}-{sale.pk:06d}'
        sale.save(update_fields=['invoice_number'])
        for product, unit, qty, line_total in validated:
            if unit:
                changed = PhoneUnit.objects.filter(pk=unit.pk, status='available', inspection_passed=True).update(status='sold')
                if changed != 1:
                    raise ValidationError({'items': f'Téléphone {unit.imei1} déjà vendu.'})
            else:
                changed = Product.objects.filter(pk=product.pk, stock_quantity__gte=qty).update(stock_quantity=F('stock_quantity')-qty)
                if changed != 1:
                    raise ValidationError({'items': f'Stock insuffisant pour {product.name}.'})
                StockMovement.objects.create(product=product, delta=-qty, reason=f'Vente {sale.invoice_number}', actor=user)
            SaleLine.objects.create(sale=sale, product=product, phone_unit=unit, description=product.name,
                                   imei=unit.imei1 if unit else '', condition=product.condition if unit else '',
                                   quantity=qty, unit_price=product.sale_price, line_total=line_total)
        if initial_payment > 0:
            Payment.objects.create(sale=sale, amount=initial_payment, method=method, received_by=user)
        return sale, True


def record_payment(sale_id, amount, method, user):
    amount = money(amount, 'amount')
    if amount <= 0:
        raise ValidationError({'amount': 'Le paiement doit être supérieur à zéro.'})
    if method not in dict(Payment.METHOD):
        raise ValidationError({'method': 'Mode de paiement inconnu.'})
    with transaction.atomic():
        sale = Sale.objects.select_for_update().filter(pk=sale_id).first()
        if not sale:
            raise ValidationError({'sale': 'Facture introuvable.'})
        if sale.status != 'confirmed':
            raise ValidationError({'sale': 'Facture annulée.'})
        if amount > sale.balance:
            raise ValidationError({'amount': 'Versement supérieur au reliquat de cette facture.'})
        Payment.objects.create(sale=sale, amount=amount, method=method, received_by=user)
        Sale.objects.filter(pk=sale.pk).update(amount_paid=F('amount_paid') + amount)
        sale.refresh_from_db()
        return sale
