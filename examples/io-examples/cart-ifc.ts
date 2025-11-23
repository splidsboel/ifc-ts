import {bind, ret, unLabel, unsafe_runLIO} from "../../src/components/monad";
import {input, output, snk, Snk, src, Src} from "../../src/components/monad-io";
import {label, Labeled, upLabel} from "../../src/components/label";

// Demo: async shopping cart rendering that keeps customer items, merchant discounts,
// and third-party ads isolated via the IFC monad.
// Run with: npx ts-node examples/ip-examples/cart-ifc.ts

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const log = (message: string) => {
    const timestamp = new Date().toISOString();
    console.log(`[${timestamp}] ${message}`);
};

// Principals in the lattice.
const customer = "Customer";
type Customer = typeof customer;
const merchant = "Merchant";
type Merchant = typeof merchant;
const adNetwork = "AdNetwork";
type AdNetwork = typeof adNetwork;
type CartSurface = Customer | Merchant;
const cartSurface: CartSurface = customer;

type CartItem = {name: string; price: number};
type CartState = {items: CartItem[]; total: number};
type Discount = {code: string; amount: number};

// Sources
const cartSource: Src<Customer, CartState> = src(customer, async () => {
    log("cart: fetching cart items (customer secret)");
    await wait(500);
    const items: CartItem[] = [
        {name: "Noise-cancelling headphones", price: 199},
        {name: "Gift for partner", price: 72},
        {name: "Discounted USB-C cable", price: 9},
    ];
    const total = items.reduce((sum, {price}) => sum + price, 0);
    return {items, total};
});

const discountSource: Src<Merchant, Discount> = src(merchant, async () => {
    log("discounts: loading merchant-only offer");
    await wait(350);
    return {code: "LOYALTY15", amount: 30};
});

const adSource: Src<AdNetwork, string> = src(adNetwork, async () => {
    log("ads: requesting sandboxed script");
    await wait(200);
    return "<script src=\"//ads.example.net/reco.js\"></script>";
});

// Sinks
// Explicit type args so TypeScript keeps the union (Customer | Merchant) instead of inferring only "Customer".
const cartSink: Snk<CartSurface, string> = snk<CartSurface, string>(cartSurface, async (payload) => {
    await wait(50);
    log(`ui (customer/merchant surface): ${payload}`);
});

const merchantAuditSink: Snk<Merchant, string> = snk(merchant, async (entry) => {
    await wait(50);
    log(`merchant log: ${entry}`);
});

const adSink: Snk<AdNetwork, string> = snk(adNetwork, async (snippet) => {
    await wait(50);
    log(`ad frame (isolated): ${snippet}`);
});

// IFC-safe workflow (allowed):
// 1) Load and display the ad snippet before any secrets are unwrapped.
// 2) Load cart + discount and render to a surface trusted by customer+merchant.
const allowedCartFlow = bind(
    input(adSource),
    (adSnippet: Labeled<AdNetwork, string>) =>
        bind(
            output(adSink)(adSnippet),
            () =>
                bind(
                    input(cartSource),
                    (labeledCart) =>
                        bind(
                            input(discountSource),
                            (labeledDiscount) =>
                                bind(
                                    unLabel(labeledCart),
                                    (cart) =>
                                        bind(unLabel(labeledDiscount), (discount) => {
                                            const lines = [
                                                `items: ${cart.items.map((i) => `${i.name} ($${i.price})`).join(", ")}`,
                                                `subtotal: $${cart.total}`,
                                                `discount: -$${discount.amount} (${discount.code})`,
                                                `total: $${cart.total - discount.amount}`,
                                            ];
                                            const renderPayload = label(cartSurface, lines.join(" | "));
                                            return output(cartSink)(renderPayload);
                                        })
                                )
                        )
                )
        )
);

// IFC-illegal examples (keep commented to preserve type safety):
// 1) Trying to send customer cart directly to the ad network would down-flow secrets.
// const illegalLeakToAds = bind(
//     input(cartSource),
//     (labeledCart) =>
//         bind(unLabel(labeledCart), (cart) => output(adSink)(label(adNetwork, JSON.stringify(cart))))
// );
//
// 2) Unlabeling the customer cart without relabeling to Merchant and then logging to merchant-only sink
//    would violate the PC constraint (Customer not <= Merchant).
// const illegalAudit = bind(
//     input(cartSource),
//     (labeledCart) =>
//         bind(unLabel(labeledCart), (cart) => output(merchantAuditSink)(label(merchant, JSON.stringify(cart))))
// );

async function runDemo() {
    log("demo: starting async IFC cart flow");
    const started = Date.now();
    await unsafe_runLIO(allowedCartFlow);
    log(`demo: finished in ${Date.now() - started}ms`);
}

runDemo().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
