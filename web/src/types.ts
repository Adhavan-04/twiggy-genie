export interface User { name: string; email: string; address: string; city: string; diet: string; allergens: string[]; budget: number }
export interface Item { dish_id: string; name: string; quantity: number; price: number }
export interface Cart { restaurant_name: string | null; items: Item[]; total: number; eta_minutes: number | null; over_budget: boolean }
export interface Order { order_id: string; status: string; restaurant_name: string; total: number; eta_minutes: number; items: Item[] }
export interface Tool { id: string; name: string; args: unknown; ok?: boolean; result?: unknown }
export interface Msg { role: "user" | "genie" | "status"; text: string; tools?: Tool[] }
