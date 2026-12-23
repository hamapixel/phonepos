from rest_framework.permissions import BasePermission

def is_owner(user):
    if not user or not user.is_authenticated:
        return False
    if user.is_superuser:
        return True
    profile = getattr(user, 'pos_profile', None)
    return bool(profile and profile.role == 'owner')


def can_sell(user):
    if is_owner(user):
        return True
    profile = getattr(user, 'pos_profile', None)
    return bool(user and user.is_authenticated and user.is_active and profile and profile.role == 'seller')


class OwnerOnly(BasePermission):
    def has_permission(self, request, view):
        return is_owner(request.user)


class SellerOrOwner(BasePermission):
    def has_permission(self, request, view):
        return can_sell(request.user)
