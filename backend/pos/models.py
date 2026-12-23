import re
import uuid
from decimal import Decimal
from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import models
from django.db.models import Q


def validate_imei(imei):
    if not re.fullmatch(r'\d{15}', imei or ''):
        raise ValidationError('Un IMEI doit contenir exactement 15 chiffres.')
    digits = [int(c) for c in imei]
    total = 0
    for i, n in enumerate(digits):
        if i % 2:  # IMEI uses Luhn with digits at 2,4,... doubled
            n *= 2
            n = (n // 10) + (n % 10)
        total += n
    if total % 10:
        raise ValidationError('Le contrôle Luhn de cet IMEI est invalide.')


class UserProfile(models.Model):
    ROLE_CHOICES = [('owner', 'Propriétaire'), ('seller', 'Vendeur'), ('technician', 'Technicien')]
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='pos_profile')
    role = models.CharField(max_length=20, choices=ROLE_CHOICES, default='seller')
    phone = models.CharField(max_length=30, blank=True)
    photo = models.ImageField(upload_to='profiles/', blank=True)


class ShopSettings(models.Model):
    name = models.CharField(max_length=120, default='FoniSugu')
    phone = models.CharField(max_length=30, blank=True)
    address = models.CharField(max_length=250, blank=True)
    footer = models.CharField(max_length=255, default='Merci pour votre confiance !')
    logo = models.ImageField(upload_to='logos/', blank=True)


class Client(models.Model):
    name = models.CharField(max_length=120)
    phone = models.CharField(max_length=30, blank=True)
    address = models.CharField(max_length=250, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return self.name


class Product(models.Model):
    KIND = [('phone', 'Téléphone'), ('accessory', 'Accessoire')]
    CONDITION = [('new', 'Neuf'), ('used', 'Occasion'), ('refurbished', 'Reconditionné')]
    kind = models.CharField(max_length=15, choices=KIND)
    name = models.CharField(max_length=160)
    brand = models.CharField(max_length=80, blank=True)
    model = models.CharField(max_length=100, blank=True)
    storage = models.CharField(max_length=32, blank=True)
    color = models.CharField(max_length=40, blank=True)
    condition = models.CharField(max_length=20, choices=CONDITION, default='new')
    barcode = models.CharField(max_length=80, unique=True, null=True, blank=True)
    purchase_price = models.DecimalField(max_digits=13, decimal_places=0, default=0)
    sale_price = models.DecimalField(max_digits=13, decimal_places=0)
    stock_quantity = models.PositiveIntegerField(default=0)  # Accessories only
    min_stock = models.PositiveIntegerField(default=3)
    active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    def clean(self):
        if self.kind == 'phone' and self.stock_quantity:
            raise ValidationError('Le stock des téléphones est géré par IMEI, pas par quantité.')
        if self.purchase_price < 0 or self.sale_price < 0:
            raise ValidationError('Les prix doivent être positifs.')

    def __str__(self):
        return self.name


class PhoneUnit(models.Model):
    STATUS = [('inspection', 'En inspection'), ('available', 'Disponible'), ('reserved', 'Réservé'),
              ('repair', 'En réparation'), ('sold', 'Vendu'), ('returned', 'Retourné')]
    product = models.ForeignKey(Product, on_delete=models.PROTECT, related_name='units')
    imei1 = models.CharField(max_length=15, unique=True, validators=[validate_imei])
    imei2 = models.CharField(max_length=15, unique=True, null=True, blank=True, validators=[validate_imei])
    status = models.CharField(max_length=20, choices=STATUS, default='inspection')
    battery_health = models.PositiveSmallIntegerField(null=True, blank=True)
    original_screen = models.BooleanField(null=True, blank=True)
    inspection_notes = models.TextField(blank=True)
    inspection_passed = models.BooleanField(default=False)
    inspected_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL)
    inspected_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    def clean(self):
        if self.product_id and self.product.kind != 'phone':
            raise ValidationError('Un IMEI ne peut appartenir qu’à un téléphone.')
        validate_imei(self.imei1)
        if self.imei2:
            validate_imei(self.imei2)
            if self.imei2 == self.imei1:
                raise ValidationError('Les deux IMEI doivent être différents.')
        all_imeis = [v for v in (self.imei1, self.imei2) if v]
        qs = PhoneUnit.objects.exclude(pk=self.pk).filter(Q(imei1__in=all_imeis) | Q(imei2__in=all_imeis))
        if qs.exists():
            raise ValidationError('Cet IMEI est déjà enregistré sur un autre appareil.')
        if self.battery_health is not None and not 0 <= self.battery_health <= 100:
            raise ValidationError('La batterie doit être entre 0 et 100 %.')


class Sale(models.Model):
    STATUS = [('confirmed', 'Confirmée'), ('void', 'Annulée')]
    idempotency_key = models.UUIDField(default=uuid.uuid4, unique=True, editable=False)
    invoice_number = models.CharField(max_length=40, unique=True, null=True, blank=True)
    client = models.ForeignKey(Client, null=True, blank=True, on_delete=models.PROTECT, related_name='sales')
    cashier = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    subtotal = models.DecimalField(max_digits=13, decimal_places=0)
    discount = models.DecimalField(max_digits=13, decimal_places=0, default=0)
    total = models.DecimalField(max_digits=13, decimal_places=0)
    amount_paid = models.DecimalField(max_digits=13, decimal_places=0, default=0)
    status = models.CharField(max_length=15, choices=STATUS, default='confirmed')
    created_at = models.DateTimeField(auto_now_add=True)

    @property
    def balance(self):
        return self.total - self.amount_paid


class SaleLine(models.Model):
    sale = models.ForeignKey(Sale, on_delete=models.PROTECT, related_name='lines')
    product = models.ForeignKey(Product, on_delete=models.PROTECT)
    phone_unit = models.ForeignKey(PhoneUnit, on_delete=models.PROTECT, null=True, blank=True)
    description = models.CharField(max_length=180)
    imei = models.CharField(max_length=15, blank=True)
    condition = models.CharField(max_length=20, blank=True)
    quantity = models.PositiveIntegerField()
    unit_price = models.DecimalField(max_digits=13, decimal_places=0)
    line_total = models.DecimalField(max_digits=13, decimal_places=0)


class Payment(models.Model):
    METHOD = [('cash', 'Espèces'), ('mobile', 'Mobile Money'), ('other', 'Autre')]
    sale = models.ForeignKey(Sale, on_delete=models.PROTECT, related_name='payments')
    amount = models.DecimalField(max_digits=13, decimal_places=0)
    method = models.CharField(max_length=15, choices=METHOD, default='cash')
    received_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    received_at = models.DateTimeField(auto_now_add=True)


class StockMovement(models.Model):
    product = models.ForeignKey(Product, on_delete=models.PROTECT)
    delta = models.IntegerField()
    reason = models.CharField(max_length=200)
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    created_at = models.DateTimeField(auto_now_add=True)
