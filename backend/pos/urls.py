from django.urls import path
from . import views

urlpatterns = [
    path('auth/login/', views.LoginView.as_view()),
    path('auth/me/', views.MeView.as_view()),
    path('auth/change-password/', views.ChangePasswordView.as_view()),
    path('catalog/', views.CatalogView.as_view()),
    path('products/', views.ProductListCreateView.as_view()),
    path('products/<int:pk>/', views.ProductDetailView.as_view()),
    path('products/<int:pk>/stock/', views.StockAdjustView.as_view()),
    path('phones/', views.PhoneListCreateView.as_view()),
    path('phones/<int:pk>/inspect/', views.InspectView.as_view()),
    path('clients/', views.ClientListCreateView.as_view()),
    path('clients/<int:pk>/account/', views.ClientAccountView.as_view()),
    path('sales/', views.SaleListCreateView.as_view()),
    path('sync/sales/', views.OfflineSaleSyncView.as_view()),
    path('sales/<int:pk>/', views.SaleDetailView.as_view()),
    path('sales/<int:pk>/payments/', views.SalePaymentView.as_view()),
    path('dashboard/', views.DashboardView.as_view()),
    path('settings/', views.ShopView.as_view()),
]
