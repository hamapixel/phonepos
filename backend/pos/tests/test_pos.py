import uuid
from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.authtoken.models import Token
from rest_framework.test import APIClient
from pos.models import Client, PhoneUnit, Product, Sale, UserProfile


class POSTests(TestCase):
    def setUp(self):
        User = get_user_model()
        self.owner = User.objects.create_superuser('owner', 'owner@example.com', 'veryStrong12345!')
        self.seller = User.objects.create_user('seller', password='veryStrong12345!')
        UserProfile.objects.create(user=self.seller, role='seller')
        self.client = APIClient()
        self.client.credentials(HTTP_AUTHORIZATION=f'Token {Token.objects.create(user=self.owner).key}')
        self.customer = Client.objects.create(name='Client A', phone='70000000')
        self.phone = Product.objects.create(kind='phone', name='iPhone 13 128 Go', condition='used', sale_price=150000)
        self.phone_unit = PhoneUnit.objects.create(product=self.phone, imei1='490154203237518')
        self.accessory = Product.objects.create(kind='accessory', name='Chargeur', sale_price=5000, stock_quantity=5)

    def sale(self, items, paid, client=None, key=None, discount=0):
        return self.client.post('/api/sales/', data={
            'idempotency_key': key or str(uuid.uuid4()), 'items': items, 'client': client,
            'amount_paid': paid, 'discount': discount, 'method': 'cash'}, format='json')

    def phone_line(self):
        return [{'product_id': self.phone.id, 'phone_unit_id': self.phone_unit.id, 'quantity': 1}]

    def accessory_line(self, quantity=1):
        return [{'product_id': self.accessory.id, 'quantity': quantity}]

    def test_phone_inspection_required_before_sale(self):
        response = self.sale(self.phone_line(), 150000)
        self.assertEqual(response.status_code, 400)
        self.assertEqual(Sale.objects.count(), 0)
        inspect = self.client.post(f'/api/phones/{self.phone_unit.id}/inspect/', {'battery_health': 87, 'original_screen': True}, format='json')
        self.assertEqual(inspect.status_code, 200)
        response = self.sale(self.phone_line(), 150000)
        self.assertEqual(response.status_code, 201)
        self.phone_unit.refresh_from_db()
        self.assertEqual(self.phone_unit.status, 'sold')
        self.assertEqual(self.sale(self.phone_line(), 150000).status_code, 400)

    def test_sale_idempotency_and_accessory_stock(self):
        key = str(uuid.uuid4())
        a = self.sale(self.accessory_line(2), 10000, key=key)
        b = self.sale(self.accessory_line(2), 10000, key=key)
        self.assertEqual(a.status_code, 201)
        self.assertEqual(b.status_code, 200)
        self.assertEqual(a.data['id'], b.data['id'])
        self.accessory.refresh_from_db()
        self.assertEqual(self.accessory.stock_quantity, 3)
        self.assertEqual(Sale.objects.count(), 1)

    def test_stock_does_not_go_negative(self):
        self.assertEqual(self.sale(self.accessory_line(6), 30000).status_code, 400)
        self.accessory.refresh_from_db()
        self.assertEqual(self.accessory.stock_quantity, 5)

    def test_partial_payment_and_invoice_specific_reliquat(self):
        a = self.sale(self.accessory_line(2), 3000, self.customer.pk)
        b = self.sale(self.accessory_line(1), 1000, self.customer.pk)
        self.assertEqual(a.status_code, 201)
        self.assertEqual(b.status_code, 201)
        self.assertEqual(a.data['balance'], '7000')
        self.assertEqual(b.data['balance'], '4000')
        overpay = self.client.post(f"/api/sales/{b.data['id']}/payments/", {'amount': 5000, 'method': 'cash'}, format='json')
        self.assertEqual(overpay.status_code, 400)
        pay = self.client.post(f"/api/sales/{a.data['id']}/payments/", {'amount': 7000, 'method': 'cash'}, format='json')
        self.assertEqual(pay.status_code, 200)
        self.assertEqual(pay.data['balance'], '0')
        self.assertEqual(Sale.objects.get(pk=b.data['id']).balance, 4000)

    def test_partial_sale_requires_customer(self):
        self.assertEqual(self.sale(self.accessory_line(), 1000).status_code, 400)
        self.assertEqual(Sale.objects.count(), 0)

    def test_atomicity_multi_line_sale(self):
        self.client.post(f'/api/phones/{self.phone_unit.pk}/inspect/', {'battery_health': 87, 'original_screen': True}, format='json')
        response = self.sale(self.phone_line() + self.accessory_line(99), 0, self.customer.pk)
        self.assertEqual(response.status_code, 400)
        self.phone_unit.refresh_from_db()
        self.assertEqual(self.phone_unit.status, 'available')
        self.assertEqual(Sale.objects.count(), 0)

    def test_seller_cannot_change_stock_but_can_sell(self):
        self.client.credentials(HTTP_AUTHORIZATION=f'Token {Token.objects.create(user=self.seller).key}')
        self.assertEqual(self.client.post('/api/products/', {'kind': 'accessory', 'name': 'Câble', 'sale_price': 2500}, format='json').status_code, 403)
        self.assertEqual(self.sale(self.accessory_line(), 5000).status_code, 201)
        response = self.client.get('/api/products/')
        self.assertEqual(response.status_code, 200)
        self.assertNotIn('purchase_price', response.data['results'][0])

    def test_imei_uniqueness_across_both_columns(self):
        p = Product.objects.create(kind='phone', name='Double SIM', sale_price=100000)
        self.assertEqual(self.client.post('/api/phones/', {'product': p.id, 'imei1': '356938035643809', 'imei2': '490154203237518'}, format='json').status_code, 400)

    def test_no_anonymous_sales(self):
        self.client.credentials()
        self.assertEqual(self.sale(self.accessory_line(), 5000).status_code, 401)


    def test_sync_retries_same_sale_without_double_stock(self):
        key = str(uuid.uuid4())
        operation = {'idempotency_key': key, 'items': self.accessory_line(2),
                     'client': None, 'discount': 0, 'amount_paid': 10000, 'expected_total': 10000, 'method': 'cash'}
        first = self.client.post('/api/sync/sales/', {'operations': [operation]}, format='json')
        second = self.client.post('/api/sync/sales/', {'operations': [operation]}, format='json')
        self.assertEqual(first.status_code, 200)
        self.assertEqual(first.data['results'][0]['state'], 'accepted')
        self.assertFalse(first.data['results'][0]['replayed'])
        self.assertEqual(second.data['results'][0]['state'], 'accepted')
        self.assertTrue(second.data['results'][0]['replayed'])
        self.assertEqual(first.data['results'][0]['sale']['id'], second.data['results'][0]['sale']['id'])
        self.accessory.refresh_from_db()
        self.assertEqual(self.accessory.stock_quantity, 3)
        self.assertEqual(Sale.objects.count(), 1)

    def test_sync_two_devices_cannot_sell_same_imei(self):
        inspect = self.client.post(f'/api/phones/{self.phone_unit.id}/inspect/',
                                   {'battery_health': 87, 'original_screen': True}, format='json')
        self.assertEqual(inspect.status_code, 200)
        def operation():
            return {'idempotency_key': str(uuid.uuid4()), 'items': self.phone_line(),
                    'client': None, 'discount': 0, 'amount_paid': 150000, 'expected_total': 150000, 'method': 'cash'}
        response = self.client.post('/api/sync/sales/',
                                    {'operations': [operation(), operation()]}, format='json')
        self.assertEqual([x['state'] for x in response.data['results']], ['accepted', 'conflict'])
        self.phone_unit.refresh_from_db()
        self.assertEqual(self.phone_unit.status, 'sold')
        self.assertEqual(Sale.objects.count(), 1)

    def test_sync_stock_shortage_does_not_affect_other_sales(self):
        operations = [
            {'idempotency_key': str(uuid.uuid4()), 'items': self.accessory_line(6),
             'discount': 0, 'amount_paid': 30000, 'expected_total': 30000, 'method': 'cash'},
            {'idempotency_key': str(uuid.uuid4()), 'items': self.accessory_line(2),
             'discount': 0, 'amount_paid': 10000, 'expected_total': 10000, 'method': 'cash'},
        ]
        response = self.client.post('/api/sync/sales/', {'operations': operations}, format='json')
        self.assertEqual([x['state'] for x in response.data['results']], ['conflict', 'accepted'])
        self.accessory.refresh_from_db()
        self.assertEqual(self.accessory.stock_quantity, 3)
        self.assertEqual(Sale.objects.count(), 1)

    def test_sync_partial_payment_preserves_invoice_balance(self):
        operation = {'idempotency_key': str(uuid.uuid4()), 'items': self.accessory_line(2),
                     'client': self.customer.id, 'discount': 0, 'amount_paid': 3000, 'expected_total': 10000, 'method': 'cash'}
        response = self.client.post('/api/sync/sales/', {'operations': [operation]}, format='json')
        self.assertEqual(response.data['results'][0]['state'], 'accepted')
        self.assertEqual(response.data['results'][0]['sale']['balance'], '7000')

    def test_sync_requires_authentication_and_valid_batch(self):
        self.assertEqual(self.client.post('/api/sync/sales/', {'operations': []}, format='json').status_code, 400)
        self.assertEqual(self.client.post('/api/sync/sales/', {'operations': [{}]}, format='json').status_code, 400)
        self.client.credentials()
        self.assertEqual(self.client.post('/api/sync/sales/',
                                          {'operations': [{'idempotency_key': str(uuid.uuid4())}]},
                                          format='json').status_code, 401)

    def test_sync_price_change_rolls_back_sale_and_stock(self):
        operation = {'idempotency_key': str(uuid.uuid4()), 'items': self.accessory_line(1),
                     'discount': 0, 'amount_paid': 5000, 'expected_total': 4000, 'method': 'cash'}
        response = self.client.post('/api/sync/sales/', {'operations': [operation]}, format='json')
        self.assertEqual(response.data['results'][0]['state'], 'conflict')
        self.accessory.refresh_from_db()
        self.assertEqual(self.accessory.stock_quantity, 5)
        self.assertEqual(Sale.objects.count(), 0)


    def test_profile_view_and_edit_own_account(self):
        response = self.client.get('/api/auth/me/')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['role'], 'owner')
        self.assertEqual(response.data['email'], 'owner@example.com')
        updated = self.client.patch('/api/auth/me/', {
            'first_name': 'Awa', 'last_name': 'Traore', 'phone': '76000000',
            'email': 'awa@example.com', 'role': 'seller', 'username': 'hacked',
        }, format='json')
        self.assertEqual(updated.status_code, 200)
        self.assertEqual(updated.data['first_name'], 'Awa')
        self.assertEqual(updated.data['phone'], '76000000')
        self.assertEqual(updated.data['role'], 'owner')
        self.owner.refresh_from_db()
        self.assertTrue(self.owner.is_superuser)
        self.assertEqual(self.owner.username, 'owner')

    def test_seller_can_edit_only_own_profile(self):
        token = Token.objects.create(user=self.seller)
        self.client.credentials(HTTP_AUTHORIZATION=f'Token {token.key}')
        response = self.client.patch('/api/auth/me/', {'first_name': 'Vendeur', 'role': 'owner'}, format='json')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['role'], 'seller')
        self.assertEqual(self.owner.first_name, '')

    def test_invalid_profile_email_is_rejected(self):
        response = self.client.patch('/api/auth/me/', {'email': 'not-an-email'}, format='json')
        self.assertEqual(response.status_code, 400)

    def test_password_change_requires_current_password_and_revokes_token(self):
        old_token = Token.objects.get(user=self.owner)
        bad = self.client.post('/api/auth/change-password/', {
            'current_password': 'incorrect', 'new_password': 'NewPassword!2026x',
            'confirm_password': 'NewPassword!2026x',
        }, format='json')
        self.assertEqual(bad.status_code, 400)
        self.owner.refresh_from_db()
        self.assertTrue(self.owner.check_password('veryStrong12345!'))
        invalid = self.client.post('/api/auth/change-password/', {
            'current_password': 'veryStrong12345!', 'new_password': 'short',
            'confirm_password': 'short',
        }, format='json')
        self.assertEqual(invalid.status_code, 400)
        good = self.client.post('/api/auth/change-password/', {
            'current_password': 'veryStrong12345!', 'new_password': 'NewPassword!2026x',
            'confirm_password': 'NewPassword!2026x',
        }, format='json')
        self.assertEqual(good.status_code, 200)
        self.owner.refresh_from_db()
        self.assertTrue(self.owner.check_password('NewPassword!2026x'))
        self.assertFalse(Token.objects.filter(key=old_token.key).exists())
        self.assertEqual(self.client.get('/api/auth/me/').status_code, 401)
        self.client.credentials()
        relogin = self.client.post('/api/auth/login/', {
            'username': 'owner', 'password': 'NewPassword!2026x'
        }, format='json')
        self.assertEqual(relogin.status_code, 200)

    def test_profile_and_password_require_authentication(self):
        self.client.credentials()
        self.assertEqual(self.client.get('/api/auth/me/').status_code, 401)
        self.assertEqual(self.client.patch('/api/auth/me/', {'first_name': 'X'}, format='json').status_code, 401)
        self.assertEqual(self.client.post('/api/auth/change-password/', {
            'current_password': 'x', 'new_password': 'y', 'confirm_password': 'y'
        }, format='json').status_code, 401)
