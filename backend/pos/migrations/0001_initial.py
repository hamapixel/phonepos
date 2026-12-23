# Initial database schema for FoniSugu PhonePOS.
import uuid
import django.core.validators
import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models
import pos.models


class Migration(migrations.Migration):
    initial = True
    dependencies = [migrations.swappable_dependency(settings.AUTH_USER_MODEL)]
    operations = [
        migrations.CreateModel(name='Client', fields=[
            ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
            ('name', models.CharField(max_length=120)),
            ('phone', models.CharField(blank=True, max_length=30)),
            ('address', models.CharField(blank=True, max_length=250)),
            ('created_at', models.DateTimeField(auto_now_add=True)),
        ]),
        migrations.CreateModel(name='Product', fields=[
            ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
            ('kind', models.CharField(choices=[('phone','Téléphone'),('accessory','Accessoire')], max_length=15)),
            ('name', models.CharField(max_length=160)),
            ('brand', models.CharField(blank=True, max_length=80)),
            ('model', models.CharField(blank=True, max_length=100)),
            ('storage', models.CharField(blank=True, max_length=32)),
            ('color', models.CharField(blank=True, max_length=40)),
            ('condition', models.CharField(choices=[('new','Neuf'),('used','Occasion'),('refurbished','Reconditionné')], default='new', max_length=20)),
            ('barcode', models.CharField(blank=True, max_length=80, null=True, unique=True)),
            ('purchase_price', models.DecimalField(decimal_places=0, default=0, max_digits=13)),
            ('sale_price', models.DecimalField(decimal_places=0, max_digits=13)),
            ('stock_quantity', models.PositiveIntegerField(default=0)),
            ('min_stock', models.PositiveIntegerField(default=3)),
            ('active', models.BooleanField(default=True)),
            ('created_at', models.DateTimeField(auto_now_add=True)),
        ]),
        migrations.CreateModel(name='ShopSettings', fields=[
            ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
            ('name', models.CharField(default='FoniSugu', max_length=120)),
            ('phone', models.CharField(blank=True, max_length=30)),
            ('address', models.CharField(blank=True, max_length=250)),
            ('footer', models.CharField(default='Merci pour votre confiance !', max_length=255)),
            ('logo', models.ImageField(blank=True, upload_to='logos/')),
        ]),
        migrations.CreateModel(name='UserProfile', fields=[
            ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
            ('role', models.CharField(choices=[('owner','Propriétaire'),('seller','Vendeur'),('technician','Technicien')], default='seller', max_length=20)),
            ('phone', models.CharField(blank=True, max_length=30)),
            ('photo', models.ImageField(blank=True, upload_to='profiles/')),
            ('user', models.OneToOneField(on_delete=django.db.models.deletion.CASCADE, related_name='pos_profile', to=settings.AUTH_USER_MODEL)),
        ]),
        migrations.CreateModel(name='PhoneUnit', fields=[
            ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
            ('imei1', models.CharField(max_length=15, unique=True, validators=[pos.models.validate_imei])),
            ('imei2', models.CharField(blank=True, max_length=15, null=True, unique=True, validators=[pos.models.validate_imei])),
            ('status', models.CharField(choices=[('inspection','En inspection'),('available','Disponible'),('reserved','Réservé'),('repair','En réparation'),('sold','Vendu'),('returned','Retourné')], default='inspection', max_length=20)),
            ('battery_health', models.PositiveSmallIntegerField(blank=True, null=True)),
            ('original_screen', models.BooleanField(blank=True, null=True)),
            ('inspection_notes', models.TextField(blank=True)),
            ('inspection_passed', models.BooleanField(default=False)),
            ('inspected_at', models.DateTimeField(blank=True, null=True)),
            ('created_at', models.DateTimeField(auto_now_add=True)),
            ('inspected_by', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, to=settings.AUTH_USER_MODEL)),
            ('product', models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name='units', to='pos.product')),
        ]),
        migrations.CreateModel(name='Sale', fields=[
            ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
            ('idempotency_key', models.UUIDField(default=uuid.uuid4, editable=False, unique=True)),
            ('invoice_number', models.CharField(blank=True, max_length=40, null=True, unique=True)),
            ('subtotal', models.DecimalField(decimal_places=0, max_digits=13)),
            ('discount', models.DecimalField(decimal_places=0, default=0, max_digits=13)),
            ('total', models.DecimalField(decimal_places=0, max_digits=13)),
            ('amount_paid', models.DecimalField(decimal_places=0, default=0, max_digits=13)),
            ('status', models.CharField(choices=[('confirmed','Confirmée'),('void','Annulée')], default='confirmed', max_length=15)),
            ('created_at', models.DateTimeField(auto_now_add=True)),
            ('cashier', models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, to=settings.AUTH_USER_MODEL)),
            ('client', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name='sales', to='pos.client')),
        ]),
        migrations.CreateModel(name='SaleLine', fields=[
            ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
            ('description', models.CharField(max_length=180)),
            ('imei', models.CharField(blank=True, max_length=15)),
            ('condition', models.CharField(blank=True, max_length=20)),
            ('quantity', models.PositiveIntegerField()),
            ('unit_price', models.DecimalField(decimal_places=0, max_digits=13)),
            ('line_total', models.DecimalField(decimal_places=0, max_digits=13)),
            ('phone_unit', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, to='pos.phoneunit')),
            ('product', models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, to='pos.product')),
            ('sale', models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name='lines', to='pos.sale')),
        ]),
        migrations.CreateModel(name='Payment', fields=[
            ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
            ('amount', models.DecimalField(decimal_places=0, max_digits=13)),
            ('method', models.CharField(choices=[('cash','Espèces'),('mobile','Mobile Money'),('other','Autre')], default='cash', max_length=15)),
            ('received_at', models.DateTimeField(auto_now_add=True)),
            ('received_by', models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, to=settings.AUTH_USER_MODEL)),
            ('sale', models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name='payments', to='pos.sale')),
        ]),
        migrations.CreateModel(name='StockMovement', fields=[
            ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
            ('delta', models.IntegerField()),
            ('reason', models.CharField(max_length=200)),
            ('created_at', models.DateTimeField(auto_now_add=True)),
            ('actor', models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, to=settings.AUTH_USER_MODEL)),
            ('product', models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, to='pos.product')),
        ]),
    ]
