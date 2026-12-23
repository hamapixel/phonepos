from django.contrib import admin
from .models import UserProfile, ShopSettings, Client, Product, PhoneUnit, Sale, SaleLine, Payment, StockMovement

for model in (UserProfile, ShopSettings, Client, Product, PhoneUnit, Sale, SaleLine, Payment, StockMovement):
    admin.site.register(model)
