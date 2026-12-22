import type { Cart, Order } from "./types";

const STEPS = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];
export const label = (s: string) => s.toLowerCase().replaceAll("_", " ");

export function Sidebar({ cart, orders, onCancel }: { cart?: Cart; orders: Order[]; onCancel: (id: string) => void }) {
  return (
    <aside className="space-y-4">
      <div className="card">
        <h2 className="font-semibold">Cart</h2>
        {!cart?.items.length ? <p className="text-sm text-stone-500">Empty</p> : (
          <>
            <p className="text-xs text-stone-500">{cart.restaurant_name} · about {cart.eta_minutes} min</p>
            <ul className="my-2 text-sm">
              {cart.items.map((i) => <li key={i.dish_id} className="flex justify-between gap-2"><span>{i.quantity} × {i.name}</span><span>₹{i.price * i.quantity}</span></li>)}
            </ul>
            <p className="flex justify-between border-t border-stone-200 pt-2 font-semibold"><span>Total</span><span>₹{cart.total}</span></p>
            {cart.over_budget && <p className="text-xs text-red-700">Over your usual budget</p>}
          </>
        )}
      </div>
      <div className="card">
        <h2 className="font-semibold">Orders</h2>
        {!orders.length && <p className="text-sm text-stone-500">None yet</p>}
        <ul className="space-y-3">
          {orders.slice(0, 5).map((o) => (
            <li key={o.order_id} className="text-sm">
              <p className="flex justify-between"><span>{o.restaurant_name}</span><span>₹{o.total}</span></p>
              <p className="capitalize text-stone-500">{label(o.status)}</p>
              {o.status !== "CANCELLED" && (
                <div className="flex gap-1" aria-hidden>
                  {STEPS.map((s, i) => <span key={s} className={`h-1 flex-1 rounded ${i <= STEPS.indexOf(o.status) ? "bg-brand" : "bg-stone-200"}`} />)}
                </div>
              )}
              {["PLACED", "ACCEPTED"].includes(o.status) && <button className="text-xs underline" onClick={() => onCancel(o.order_id)}>Cancel</button>}
            </li>
          ))}
        </ul>
      </div>
    </aside>
  );
}
