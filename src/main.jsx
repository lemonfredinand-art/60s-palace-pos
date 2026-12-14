import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { createClient } from '@supabase/supabase-js';
import './style.css';

const url = import.meta.env.VITE_SUPABASE_URL;
const anon = import.meta.env.VITE_SUPABASE_ANON_KEY;
const supabase = url && anon ? createClient(url, anon) : null;
const money = n => new Intl.NumberFormat('en-GH',{style:'currency',currency:'GHS',maximumFractionDigits:2}).format(Number(n||0));

function App(){
  const [session,setSession]=useState(null), [profile,setProfile]=useState(null);
  const [email,setEmail]=useState(''), [password,setPassword]=useState('');
  const [products,setProducts]=useState([]), [cart,setCart]=useState([]);
  const [category,setCategory]=useState('All'), [search,setSearch]=useState('');
  const [orderType,setOrderType]=useState('dine_in'), [table,setTable]=useState('');
  const [payment,setPayment]=useState('cash'), [busy,setBusy]=useState(false), [message,setMessage]=useState('');
  const [sales,setSales]=useState([]);
const [selectedSale,setSelectedSale]=useState(null);
const [selectedOrder,setSelectedOrder]=useState(null);
const [selectedOrderItems,setSelectedOrderItems]=useState([]);
const [outstandingOrders,setOutstandingOrders]=useState([]);
const [tillSession,setTillSession]=useState(null);
  const [receipt,setReceipt]=useState(null);
  useEffect(()=>{ if(!supabase)return; supabase.auth.getSession().then(({data})=>setSession(data.session)); const {data:{subscription}}=supabase.auth.onAuthStateChange((_e,s)=>setSession(s)); return ()=>subscription.unsubscribe(); },[]);
  useEffect(()=>{ if(session) loadProfile(); else {setProfile(null);setProducts([])} },[session]);
  async function loadProfile(){
    const {data,error}=await supabase.from('profiles').select('*').eq('id',session.user.id).single();
    if(error){setMessage('Your login exists, but an active staff profile has not been assigned. Ask the owner to set your role.');return}
    setProfile(data);
await loadProducts(data);
await loadSales(data);
await loadTillSession(data);
await loadOutstandingOrders(data);
  }
async function loadTillSession(p) {
  if (!p) return;

  let q = supabase
    .from('till_sessions')
    .select('*')
    .eq('status', 'open')
    .order('opened_at', { ascending: false })
    .limit(1);

  if (p.role !== 'owner') {
    q = q.eq('branch_id', p.branch_id);
  }

  const { data, error } = await q.maybeSingle();

  if (error) {
    setMessage(error.message);
    return;
  }

  setTillSession(data || null);
}
async function loadOutstandingOrders(p) {
  if (!p) return;

  let q = supabase
    .from('orders')
.select('id,order_number,total,amount_paid,payment_method,created_at,table_label,order_type,order_items(id,product_name,quantity,unit_price,line_total)')
    .neq('status', 'cancelled')
    .order('created_at', { ascending: false });

  if (p.role !== 'owner') {
    q = q.eq('branch_id', p.branch_id);
  }

  const { data, error } = await q;

  if (error) {
    setMessage(error.message);
    return;
  }

 const unpaid = (data || []).filter(x => {
  const paid = Number(x.amount_paid || 0);
  const total = Number(x.total || 0);
  const balance = total - paid;

  if (balance <= 0) return false;

  // Older orders with a payment method other than credit
  // were treated as already paid before payment tracking.
  if (paid === 0 && x.payment_method !== 'credit') return false;

  return true;
});

  setOutstandingOrders(unpaid);
}
async function collectPayment(order, amount, method) {
  if (!tillSession) {
    setMessage('Open the restaurant till before collecting payment.');
    return;
  }

  const balance = Number(order.total) - Number(order.amount_paid || 0);
  const paymentAmount = Number(amount);

  if (
    !Number.isFinite(paymentAmount) ||
    paymentAmount <= 0 ||
    paymentAmount > balance
  ) {
    setMessage('Enter a valid amount within the outstanding balance.');
    return;
  }

  setBusy(true);
  setMessage('');

  const { error } = await supabase
    .from('order_payments')
    .insert({
      order_id: order.id,
      session_id: tillSession.id,
      recorded_by: session.user.id,
      amount: paymentAmount,
      payment_method: method
    });

  if (error) {
    setMessage(error.message);
    setBusy(false);
    return;
  }

  setMessage(`Payment of ${money(paymentAmount)} recorded successfully.`);

  await loadOutstandingOrders(profile);
  await loadSales(profile);

  setBusy(false);
}
async function openTill(openingCash) {
  if (!profile) return;

  if (tillSession) {
    setMessage('A till session is already open.');
    return;
  }

  setBusy(true);
  setMessage('');

  const branchId = profile.branch_id || (
    await supabase.from('branches')
      .select('id')
      .eq('code', 'PAL-001')
      .single()
  ).data?.id;

  if (!branchId) {
    setMessage('No branch is assigned to this account.');
    setBusy(false);
    return;
  }

  const { data, error } = await supabase
    .from('till_sessions')
    .insert({
      branch_id: branchId,
      opened_by: session.user.id,
      opening_cash: Number(openingCash) || 0
    })
    .select()
    .single();

  if (error) {
    setMessage(error.message);
    setBusy(false);
    return;
  }

  setTillSession(data);
  setMessage('Till session opened successfully.');
  setBusy(false);
}
async function closeTill(closingCash) {
  if (!tillSession) {
    setMessage('There is no open till session.');
    return;
  }

  setBusy(true);
  setMessage('');

  const { data: orders, error: ordersError } = await supabase
    .from('orders')
    .select('id,total,amount_paid')
    .eq('session_id', tillSession.id);

  if (ordersError) {
    setMessage(ordersError.message);
    setBusy(false);
    return;
  }

  const { data: payments, error: paymentsError } = await supabase
    .from('order_payments')
    .select('amount,payment_method')
    .eq('session_id', tillSession.id);

  if (paymentsError) {
    setMessage(paymentsError.message);
    setBusy(false);
    return;
  }

  const totalSales = (orders || []).reduce((sum, x) => sum + Number(x.total || 0), 0);
  const totalPaid = (payments || []).reduce((sum, x) => sum + Number(x.amount || 0), 0);
  const totalUnpaid = (orders || []).reduce(
    (sum, x) => sum + Math.max(0, Number(x.total || 0) - Number(x.amount_paid || 0)),
    0
  );
  const cashPayments = (payments || [])
    .filter(x => x.payment_method === 'cash')
    .reduce((sum, x) => sum + Number(x.amount || 0), 0);

  const expectedCash = Number(tillSession.opening_cash || 0) + cashPayments;

  const { data, error } = await supabase
    .from('till_sessions')
    .update({
      closed_by: session.user.id,
      closing_cash: Number(closingCash) || 0,
      expected_cash: expectedCash,
      total_sales: totalSales,
      total_paid: totalPaid,
      total_unpaid: totalUnpaid,
      status: 'closed',
      closed_at: new Date().toISOString()
    })
    .eq('id', tillSession.id)
    .select()
    .single();

  if (error) {
    setMessage(error.message);
    setBusy(false);
    return;
  }

  setTillSession(null);
  setMessage('Till session closed successfully.');
  setBusy(false);
}
  async function loadProducts(p){
    let q=supabase.from('products').select('*').eq('active',true).order('category').order('name');
    if(p.role!=='owner') q=q.or(`branch_id.is.null,branch_id.eq.${p.branch_id}`);
    const {data,error}=await q;
    if(error){setMessage(error.message);return}
    const ids=(data||[]).map(x=>x.id);
    let priceMap={};
    if(p.branch_id && ids.length){const r=await supabase.from('branch_prices').select('product_id,price').eq('branch_id',p.branch_id).in('product_id',ids);(r.data||[]).forEach(x=>priceMap[x.product_id]=x.price)}
    setProducts((data||[]).map(x=>({...x,product_name:x.name,price:priceMap[x.id]??x.default_price})));
  }
 
async function loadSales(p) {
  let allSales = [];
  let start = 0;
  const pageSize = 1000;

  while (true) {
    let q = supabase
      .from('orders')
     .select('id,order_number,total,payment_method,status,created_at,order_items(id,product_name,quantity,unit_price,line_total)')
      .order('created_at', { ascending: false })
      .range(start, start + pageSize - 1);

    if (p.role !== 'owner') {
      q = q.eq('branch_id', p.branch_id);
    }

    const { data, error } = await q;

    if (error) {
      setMessage(error.message);
      return;
    }

    allSales = allSales.concat(data || []);

    if (!data || data.length < pageSize) break;

    start += pageSize;
  }

  setSales(allSales);
}

  async function login(e){e.preventDefault();setBusy(true);setMessage('');const {error}=await supabase.auth.signInWithPassword({email,password});if(error)setMessage(error.message);setBusy(false)}
  async function logout(){await supabase.auth.signOut();setCart([])}
  function add(p){setCart(old=>{const found=old.find(x=>x.id===p.id);return found?old.map(x=>x.id===p.id?{...x,quantity:x.quantity+1}:x):[...old,{...p,quantity:1}]})}
  function changeQty(id,n){setCart(old=>old.map(x=>x.id===id?{...x,quantity:Math.max(0,x.quantity+n)}:x).filter(x=>x.quantity>0))}
  const total=useMemo(()=>cart.reduce((s,x)=>s+Number(x.price)*x.quantity,0),[cart]);
  const categories=['All',...new Set(products.map(p=>p.category))];
  const shown=products.filter(p=>(category==='All'||p.category===category)&&p.product_name.toLowerCase().includes(search.toLowerCase()));
  const completedSales = sales.filter(s => s.status === 'completed');

const today = new Date();

const todaysSales = completedSales.filter(s => {
  const d = new Date(s.created_at);
  return d.getFullYear() === today.getFullYear() &&
    d.getMonth() === today.getMonth() &&
    d.getDate() === today.getDate();
});

const monthlySales = completedSales.filter(s => {
  const d = new Date(s.created_at);
  return d.getFullYear() === today.getFullYear() &&
    d.getMonth() === today.getMonth();
});

const todayRevenue = todaysSales.reduce(
  (sum, s) => sum + Number(s.total || 0), 0
);

const monthRevenue = monthlySales.reduce(
  (sum, s) => sum + Number(s.total || 0), 0
);

async function checkout() {
  if (!cart.length) return;

  if (!tillSession) {
    setMessage('Please open the restaurant till before creating an order.');
    return;
  }

  if (!profile.branch_id && profile.role !== 'owner') {
    setMessage('No branch assigned to this staff account.');
    return;
  }

  const saleTotal = Number(total);

  let initialPaid = 0;

  if (payment !== 'credit') {
    const rawAmount = prompt(
      `Order total: ${money(saleTotal)}\nEnter amount received:`,
      String(saleTotal)
    );

    if (rawAmount === null) return;

    initialPaid = Number(rawAmount);

    if (
      !Number.isFinite(initialPaid) ||
      initialPaid < 0 ||
      initialPaid > saleTotal
    ) {
      setMessage('Enter a valid payment amount not exceeding the order total.');
      return;
    }
  }

  setBusy(true);
const ticketWindow = window.open('', '_blank', 'width=400,height=700');

if (!ticketWindow) {
  setMessage('Please allow pop-ups for this POS so order tickets can print.');
  setBusy(false);
  return;
}
  setMessage('');

  const branchId = profile.branch_id || (
    await supabase.from('branches')
      .select('id')
      .eq('code', 'PAL-001')
      .single()
  ).data?.id;

  if (!branchId) {
    setMessage('Could not identify the restaurant branch.');
    setBusy(false);
    ticketWindow.close();
    return;
  }

const items = cart.map(x => ({
  id: x.id,
  product_name: x.product_name,
  category: x.category,
  quantity: x.quantity,
  price: Number(x.price),
  line_total: Number(x.price) * x.quantity
}));

  const { data: order, error } = await supabase
    .from('orders')
    .insert({
      branch_id: branchId,
      session_id: tillSession.id,
      order_type: orderType.replace(/-/g, '_'),
      table_label: table || null,
      payment_method: initialPaid > 0 ? payment : 'credit',
      status: 'completed',
      subtotal: saleTotal,
      discount: 0,
      total: saleTotal,
      amount_paid: 0,
      created_by: session.user.id
    })
    .select()
    .single();

  if (error) {
    setMessage(error.message);
    setBusy(false);
    ticketWindow.close();
    return;
  }

  const rows = items.map(x => ({
    order_id: order.id,
    product_id: x.id,
    product_name: x.product_name,
    quantity: x.quantity,
    unit_price: x.price,
    line_total: x.line_total
  }));

  const result = await supabase.from('order_items').insert(rows);

  if (result.error) {
    setMessage('Order created but items did not save: ' + result.error.message);
    setBusy(false);
    ticketWindow.close();
    return;
  }

  if (initialPaid > 0) {
    const { error: paymentError } = await supabase
      .from('order_payments')
      .insert({
        order_id: order.id,
        session_id: tillSession.id,
        recorded_by: session.user.id,
        amount: initialPaid,
        payment_method: payment
      });

    if (paymentError) {
      setMessage('Order saved, but payment did not save: ' + paymentError.message);
      setBusy(false);
      ticketWindow.close();
      return;
    }
  }
const kitchenCategories = [
  'Local Meals',
  'Main Meals',
  'Pasta & Noodles',
  'Protein Extras',
  'Salads',
  'Sandwiches',
  'Sauces',
  'Sides',
  'Starters',
  'Sunday Specials',
  'Wraps'
];

const barCategories = [
  'Beers',
  'Shots',
  'Soft Drinks & Water',
  'Wines'
];

const kitchenItems = items.filter(x =>
  kitchenCategories.includes(x.category)
);

const barItems = items.filter(x =>
  barCategories.includes(x.category)
);

const ticketDate = new Date().toLocaleString();

function ticketSection(title, ticketItems) {
  if (!ticketItems.length) return '';

  return `
    <div class="ticket">
      <h2>${title}</h2>
      <p><b>Order #${order.order_number}</b></p>
      <p>${orderType.replace(/_/g, ' ').toUpperCase()}</p>
      ${table ? `<p>Table: ${table}</p>` : ''}
      <p>${ticketDate}</p>
      <hr>
      ${ticketItems.map(x => `
        <div class="item">
          <b>${x.quantity} × ${x.product_name}</b>
        </div>
      `).join('')}
      <hr>
      <p>PLEASE PREPARE THIS ORDER</p>
    </div>
  `;
}

const ticketHtml = `
<html>
<head>
  <title>Order Tickets</title>
  <style>
    @page {
      size: 80mm auto;
      margin: 3mm;
    }

    body {
      width: 74mm;
      font-family: Arial, sans-serif;
      color: black;
      font-size: 14px;
    }

    .ticket {
      page-break-after: always;
      padding-bottom: 15px;
    }

    h2 {
      text-align: center;
      font-size: 22px;
      margin-bottom: 10px;
    }

    p {
      margin: 6px 0;
    }

    .item {
      font-size: 17px;
      margin: 12px 0;
    }
  </style>
</head>
<body>
  ${ticketSection('KITCHEN ORDER', kitchenItems)}
  ${ticketSection('BAR ORDER', barItems)}
</body>
</html>
`;

ticketWindow.document.open();
ticketWindow.document.write(ticketHtml);
ticketWindow.document.close();
ticketWindow.focus();
ticketWindow.print();
  setReceipt({
    order,
    items,
    total: saleTotal,
    payment: initialPaid > 0 ? payment : 'credit',
    orderType,
    table,
    createdAt: new Date().toISOString()
  });

  setMessage(
    `Order #${order.order_number} saved. Paid: ${money(initialPaid)}. Balance: ${money(saleTotal - initialPaid)}`
  );

setCart([]);
setTable('');
await loadSales(profile);
await loadOutstandingOrders(profile);
setBusy(false);
}

  if(!supabase)return <main className="setup"><div className="brand">THE 60'S <span>PALACE</span></div><h1>POS setup required</h1><p>Add your Supabase project URL and public anon/publishable key to the <code>.env</code> file, then restart the app.</p><p>Follow <b>README.md</b> for the database and security setup. This project is not connected to a live database yet.</p></main>;
  
if(!session)return <main className="login">
  <div className="brand">THE 60'S <span>PALACE</span></div>
  <h1>Restaurant POS</h1>
  <p className="muted">Black & Gold Edition</p>
  <form onSubmit={login}>
    <label>Email address</label>
    <input type="email" value={email} onChange={e=>setEmail(e.target.value)} required/>
    <label>Password</label>
    <input type="password" value={password} onChange={e=>setPassword(e.target.value)} required/>
    <button disabled={busy}>{busy?'Signing in…':'Sign in'}</button>
  </form>
  {message&&<p className="notice">{message}</p>}
</main>;
  return <>
<div className="app"><header><div><div className="brand small">THE 60'S <span>PALACE</span></div><div className="muted">POS · {profile?.role||'Staff'} · {profile?.branch_id?'Branch account':'Owner account'}</div></div><button className="ghost" onClick={logout}>Sign out</button></header>

<section className="till-panel">
  <h2>Restaurant Till</h2>

  {tillSession ? (
    <>
      <p style={{color:'green'}}>Till is OPEN</p>
      <p>Opened: {new Date(tillSession.opened_at).toLocaleString()}</p>
      <p>Opening cash: {money(tillSession.opening_cash)}</p>
      <button
        className="checkout"
        disabled={busy}
        onClick={() => {
          const amount = prompt('Enter the actual cash counted at closing:');
          if (amount !== null && amount.trim() !== '' && Number(amount) >= 0) {
            closeTill(amount);
          }
        }}
      >
        Close Till
      </button>
    </>
  ) : (
    <>
      <p style={{color:'red'}}>Till is CLOSED</p>
      <button
        className="checkout"
        disabled={busy}
        onClick={() => {
          const amount = prompt('Enter opening cash amount:');
          if (amount !== null && amount.trim() !== '' && Number(amount) >= 0) {
            openTill(amount);
          }
        }}
      >
        Open Till
      </button>
    </>
  )}
</section>

<div className="layout">
  <nav className="category-sidebar">
    <h2>Categories</h2>
    {categories.map(c => (
      <button
        key={c}
        className={category === c ? 'active' : ''}
        onClick={() => setCategory(c)}
      >
        {c}
      </button>
    ))}
  </nav>

  <section className="catalog"><div className="sectionhead"><div><h1>New order</h1><p className="muted">Select items to add them to the bill</p></div><input className="search" placeholder="Search menu…" value={search} onChange={e=>setSearch(e.target.value)}/></div>
           <div className="products">{shown.map(p=><button className="product" key={p.id} onClick={()=>add(p)}><span>{p.product_name}</span><b>{money(p.price)}</b><small>{p.category}</small></button>)}</div>
    </section>
    <aside className="bill"><h2>Current bill</h2><div className="billitems">{cart.length?cart.map(x=><div className="billitem" key={x.id}><div><b>{x.product_name}</b><small>{money(x.price)} each</small></div><div className="qty"><button onClick={()=>changeQty(x.id,-1)}>−</button><b>{x.quantity}</b><button onClick={()=>changeQty(x.id,1)}>+</button></div><strong>{money(x.price*x.quantity)}</strong></div>):<p className="muted empty">No items added yet</p>}</div>
      <label>Order type</label><select value={orderType} onChange={e=>setOrderType(e.target.value)}><option value="dine_in">dine_in</option><option value="takeaway">Takeaway</option><option value="delivery">Delivery</option></select>
      {orderType==='dine_in'&&<><label>Table / seat</label><input value={table} onChange={e=>setTable(e.target.value)} placeholder="e.g. Table 4"/></>}
      <label>Payment method</label><select value={payment} onChange={e=>setPayment(e.target.value)}><option value="cash">Cash</option><option value="momo">Mobile Money</option><option value="card">Card</option><option value="credit">Credit</option></select>
      <div className="total"><span>Total</span><b>{money(total)}</b></div><button className="checkout" disabled={!cart.length||busy} onClick={checkout}>{busy?'Saving…':'Complete sale'}</button>

{message&&<p className="notice">{message}</p>}


<button
  onClick={() => {
    if (!receipt) {
      alert('No receipt available. Complete a sale first.');
      return;
    }

    const printWindow = window.open('', '_blank', 'width=400,height=700');

    if (!printWindow) {
      alert('Please allow pop-ups for this POS.');
      return;
    }

    const receiptHtml = `
      <!DOCTYPE html>
      <html>
      <head>
        <title>60s Palace Receipt</title>
        <style>
          @page { size: 80mm auto; margin: 2mm; }
          * { box-sizing: border-box; }
          body {
            width: 76mm;
            margin: 0;
            padding: 0;
            color: #000;
            background: #fff;
            font-family: Arial, sans-serif;
            font-size: 11px;
            line-height: 1.3;
          }
          .center { text-align: center; }
          h2 { font-size: 17px; margin: 3px 0; }
          p { margin: 3px 0; }
          hr { border: 0; border-top: 1px dashed #000; margin: 7px 0; }
          .item { margin: 5px 0; }
          .line, .total {
            display: flex;
            justify-content: space-between;
            gap: 6px;
          }
          .total { font-size: 14px; font-weight: bold; }
        </style>
      </head>
      <body>
        <div class="center">
          <h2>THE 60'S PALACE</h2>
          <p>Restaurant & Lounge</p>
          <p>North Legon–Agbogba Rd</p>
          <p>Tel: 0538008877</p>
        </div>
        <hr>
        <p>Receipt: #${receipt.order.order_number}</p>
        <p>Date: ${new Date(receipt.createdAt).toLocaleString()}</p>
        <p>Order: ${receipt.orderType.replace('_',' ').toUpperCase()}</p>
        ${receipt.table ? `<p>Table: ${receipt.table}</p>` : ''}
        <p>Payment: ${receipt.payment.toUpperCase()}</p>
        <hr>
        ${receipt.items.map(item => `
          <div class="item">
            <div>${item.product_name}</div>
            <div class="line">
              <span>${item.quantity} x ${money(item.price)}</span>
              <b>${money(item.line_total)}</b>
            </div>
          </div>
        `).join('')}
        <hr>
        <div class="total">
          <span>TOTAL</span>
          <b>${money(receipt.total)}</b>
        </div>
        <hr>
        <div class="center">
          <p>Thank you for dining with us.</p>
        </div>
      </body>
      </html>
    `;

    printWindow.document.open();
    printWindow.document.write(receiptHtml);
    printWindow.document.close();
    printWindow.focus();
    printWindow.print();
  }}
  style={{
    background: 'green',
    color: 'white',
    padding: '15px',
    margin: '10px',
    cursor: 'pointer'
  }}
>
  PRINT LAST RECEIPT
</button>

   </aside> 
</div>
<section className="reports">
  <h2>Sales Dashboard</h2>

  <div className="report-cards">
    <div className="report-card">
      <small>Today's Revenue</small>
      <h2>{money(todayRevenue)}</h2>
      <p>{todaysSales.length} completed orders</p>
    </div>

    <div className="report-card">
      <small>This Month's Revenue</small>
      <h2>{money(monthRevenue)}</h2>
      <p>{monthlySales.length} completed orders</p>
    </div>
  </div>
</section>
<section
  className="outstanding"
  style={{
    display: 'block',
    visibility: 'visible',
    minHeight: '120px',
    background: '#171717',
    color: '#ffffff',
    padding: '20px',
    margin: '25px 0',
    border: '1px solid #c9a227',
    borderRadius: '10px'
  }}
>
  <h2>Outstanding Payments</h2>

  {outstandingOrders.length === 0 ? (
    <p className="muted">No outstanding payments.</p>
  ) : (
    outstandingOrders.map(order => {
      const balance = Number(order.total) - Number(order.amount_paid || 0);

      return (
     
<div className="outstanding-item" key={order.id}>
  <div>
    <b>Order #{order.order_number}</b>
    <p>Total: {money(order.total)}</p>
    <p>Paid: {money(order.amount_paid || 0)}</p>
    <strong>Balance: {money(balance)}</strong>

    <button
      onClick={() => setSelectedOrder(order)}
      style={{ marginTop: '10px' }}
    >
      View Order Details
    </button>
  </div>

  <button
    disabled={busy || !tillSession}
    onClick={() => {
      const amount = prompt(
        `Outstanding balance: ${money(balance)}\nEnter amount received:`,
        String(balance)
      );

      if (amount === null) return;

      const method = prompt(
        'Enter payment method: cash, momo or card'
      );

      if (!method) return;

      const selectedMethod = method.trim().toLowerCase();

      if (!['cash', 'momo', 'card'].includes(selectedMethod)) {
        alert('Invalid payment method.');
        return;
      }

      collectPayment(order, amount, selectedMethod);
    }}
  >
    Collect Payment
  </button>
</div>

      );
    })
  )}
</section>
{selectedOrder && (
  <section className="recent">
    <h2>Outstanding Order #{selectedOrder.order_number} Details</h2>

    <p>Total: {money(selectedOrder.total)}</p>
    <p>Paid: {money(selectedOrder.amount_paid || 0)}</p>
    <p>
      Balance: {money(
        Number(selectedOrder.total) - Number(selectedOrder.amount_paid || 0)
      )}
    </p>

    <h3>Products ordered</h3>

    {(selectedOrder.order_items || []).map(item => (
      <div key={item.id} className="sale-item">
        <span>{item.product_name} × {item.quantity}</span>
        <b>{money(item.line_total)}</b>
        <small>Unit price: {money(item.unit_price)}</small>
      </div>
    ))}

    <button onClick={() => setSelectedOrder(null)}>
      Close Details
    </button>
  </section>
)}

   <section className="recent">
  <h2>Recent sales</h2>

  <div className="sales">
    {sales.map(s => (
      <div
        key={s.id}
        onClick={() => {
          setSelectedSale(s);
        }}
        style={{ cursor: 'pointer' }}
      >
        <span>Sale #{s.order_number}</span>
        <b>{money(s.total)}</b>
        <small>
          {s.payment_method || '—'} · {new Date(s.created_at).toLocaleString()}
        </small>
        <small>Click to view order details</small>
      </div>
    ))}
  </div>
</section>
{selectedSale && (
  <section className="recent">
    <h2>Order #{selectedSale.order_number} Details</h2>

    <p>
      Date: {new Date(selectedSale.created_at).toLocaleString()}
    </p>

    <p>Payment method: {selectedSale.payment_method || '—'}</p>

    <h3>Products ordered</h3>

    {(selectedSale.order_items || []).map(item => (
      <div key={item.id} className="sale-item">
        <span>
          {item.product_name} × {item.quantity}
        </span>
        <b>{money(item.line_total)}</b>
        <small>Unit price: {money(item.unit_price)}</small>
      </div>
    ))}

    <h3>Total: {money(selectedSale.total)}</h3>

    <button onClick={() => setSelectedSale(null)}>
      Close Details
    </button>
  </section>
)}
   <footer>THE 60'S PALACE · GH₵ · {profile?.branch_id?'Branch workspace':'Owner workspace'}</footer>
</div>
<p style={{color:'red'}}>RECEIPT PRINT TEST</p>
{receipt&&<div className="receipt-print">
<p>INSIDE RECEIPT TEST</p>
  <div className="receipt-center">
    <h2>THE 60'S PALACE</h2>
    <p>Restaurant & Lounge</p>
    <p>North Legon–Agbogba Rd</p>
    <p>Tel: 0538008877</p>
  </div>

  <hr/>

  <p>Receipt: #{receipt.order.order_number}</p>
  <p>Date: {new Date(receipt.createdAt).toLocaleString()}</p>
  <p>Order: {receipt.orderType.replace('_',' ').toUpperCase()}</p>
  {receipt.table&&<p>Table: {receipt.table}</p>}
  <p>Payment: {receipt.payment.toUpperCase()}</p>

  <hr/>

  <div className="receipt-items">
    {receipt.items.map(item=><div className="receipt-item" key={item.id}>
      <div>{item.product_name}</div>
      <div className="receipt-line">
        <span>{item.quantity} x {money(item.price)}</span>
        <b>{money(item.line_total)}</b>
      </div>
    </div>)}
  </div>

  <hr/>

  <div className="receipt-total">
    <span>TOTAL</span>
    <b>{money(receipt.total)}</b>
  </div>

  <hr/>
  <div className="receipt-center">
    <p>Thank you for dining with us.</p>
  </div>
</div>}
</>
}
createRoot(document.getElementById('root')).render(<App/>);
