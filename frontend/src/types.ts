export type Role = 'owner' | 'seller' | 'technician' | 'unassigned'
export type User = { id: number; username: string; role: Role; first_name?: string; last_name?: string; email?: string; phone?: string; photo?: string | null }
export type CatalogItem = { key: string; kind: 'phone' | 'accessory'; product_id: number; phone_unit_id: number | null; name: string; detail: string; price: number; stock: number; code: string }
export type Product = { id: number; kind: 'phone' | 'accessory'; name: string; brand: string; model: string; storage: string; color: string; condition: 'new'|'used'|'refurbished'; barcode: string | null; purchase_price?: string; sale_price: string; stock_quantity: number; min_stock: number; active: boolean; available_quantity: number }
export type Phone = { id: number; product: number; product_name: string; condition: string; imei1: string; imei2?: string; status: string; battery_health: number|null; original_screen: boolean|null; inspection_notes: string; inspection_passed: boolean }
export type Client = { id: number; name: string; phone: string; address: string; debt_total: number; unpaid_invoices: {number:string;balance:number}[] }
export type Line = { description: string; imei: string; condition: string; quantity: number; unit_price: string; line_total: string }
export type Payment = { id: number; amount: string; method: string; received_at: string; received_by_name?: string }
export type Sale = { id: number; invoice_number: string; client: number|null; client_name: string; cashier_name: string; subtotal: string; discount: string; total: string; amount_paid: string; balance: string; status: string; created_at: string; lines: Line[]; payments: Payment[] }
export type Shop = { name: string; phone: string; address: string; footer: string; logo?: string|null }
export type Dashboard = { revenue_today: number; collected_today: number; outstanding: number; sales_count: number; phones_sold_today: number; phones_available: number; accessories_low: number }
export type Page = 'dashboard'|'pos'|'stock'|'clients'|'sales'|'settings'|'sync'|'profile'
export type CartItem = CatalogItem & { quantity: number }

export type ClientAccount = { client: Client; debt_total: string; invoice_count: number; unpaid_count: number; results: Sale[]; count: number; page: number; pages: number }
