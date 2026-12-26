(function () {
  'use strict';
  const root = document.getElementById('studio-app');
  const state = {
    locale: readLocale(), store: null, products: [], cart: {}, loading: true, error: '',
    busy: false, confirmation: null, pending: null, requestPending: null, formError: ''
  };
  const strings = {
    ar: {
      studio:'ثنارة',loading:'جارٍ تحميل الصفحة…',tryAgain:'إعادة المحاولة',unavailable:'المتجر غير متاح',unavailableText:'قد يكون الرابط غير صحيح أو أن المشروع لم يُنشر بعد.',
      browse:'تصفّح الكتالوج',cart:'طلبك',emptyCart:'أضف عنصرًا إلى طلبك للمتابعة.',add:'أضف للطلب',remove:'إزالة',available:'المتاح',soldOut:'غير متاح حاليًا',
      products:'الكتالوج',nothing:'لا يوجد وصف',price:'السعر',currency:'ر.س',subtotal:'المجموع',sendOrder:'إرسال طلب غير مدفوع',
      customer:'الاسم',phone:'رقم الهاتف',notes:'ملاحظات (اختياري)',orderHint:'إرسال الطلب لا يجمع أي دفعة. سيتواصل النشاط لتأكيد التفاصيل.',
      requestHint:'إرسال الطلب هو استفسار فقط. لا يُنشئ موعدًا مؤكدًا.',bookingTitle:'اطلب موعدًا',bookingText:'شارك بيانات التواصل والوقت المفضل. هذا طلب فقط، وليس موعدًا مؤكدًا.',
      contactTitle:'تواصل مع النشاط',contactText:'أرسل استفسارك وسيتواصل معك النشاط مباشرة.',subscriptionTitle:'اطلب معلومات الباقة',
      subscriptionText:'أرسل طلب الباقة ليتواصل معك النشاط. لا يتم تفعيل فوترة متكررة.',
      date:'الوقت المفضل',plan:'الباقة',choosePlan:'اختر باقة',sendRequest:'إرسال الطلب',required:'يرجى تعبئة الحقول المطلوبة.',
      confirmation:'وصل طلبك',reference:'رقم الطلب',received:'وقت الاستلام',unpaid:'غير مدفوع',successOrder:'تم تسجيل الطلب كطلب غير مدفوع. لم يتم تحصيل أي مبلغ.',
      successRequest:'تم إرسال طلبك إلى النشاط. هذا ليس تأكيدًا لحجز أو اشتراك.',
      retryUncertain:'تعذّر تأكيد النتيجة. أعد المحاولة لإرسال الطلب نفسه دون إنشاء طلب مكرر.',
      genericError:'تعذّر إكمال الطلب الآن. راجع الاتصال وحاول مرة أخرى.',stockError:'الكمية المطلوبة تتجاوز المتاح.',
      requestError:'تعذّر إرسال الطلب. تحقّق من البيانات ثم حاول مرة أخرى.',backToCatalog:'العودة للكتالوج',
      PHYSICAL:'منتج',DIGITAL:'رقمي',SERVICE:'خدمة',SUBSCRIPTION_PLAN:'باقة',STORE:'كتالوج المتجر',
      BOOKING_APP:'طلبات المواعيد',CRM_SYSTEM:'تواصل',SAAS_SYSTEM:'طلبات الباقات',emptyProducts:'لا توجد عناصر منشورة في الكتالوج.',
      noPlan:'لا توجد باقات متاحة الآن.',safeTitle:'تجربة واضحة',noBilling:'لا توجد دفعة أو فوترة متكررة عبر هذه الصفحة.',
      quantity:'الكمية',datePast:'اختر وقتًا في المستقبل.',phoneHelp:'أدخل رقمًا يمكن للنشاط التواصل معك من خلاله.',
      slugMissing:'الرابط لا يحتوي على معرّف متجر.'
    },
    en: {
      studio:'Thanarah',loading:'Loading this page…',tryAgain:'Try again',unavailable:'This store is unavailable',unavailableText:'The link may be incorrect, or the project has not been published.',
      browse:'Browse catalog',cart:'Your request',emptyCart:'Add an item to continue.',add:'Add to request',remove:'Remove',available:'available',soldOut:'Currently unavailable',
      products:'Catalog',nothing:'No description',price:'Price',currency:'SAR',subtotal:'Subtotal',sendOrder:'Send unpaid order request',
      customer:'Name',phone:'Phone',notes:'Notes (optional)',orderHint:'Sending this request does not collect payment. The business will follow up to confirm details.',
      requestHint:'This is an inquiry only. It does not create a confirmed booking.',bookingTitle:'Request a time',bookingText:'Share your contact details and preferred time. This is a request, not a confirmed appointment.',
      contactTitle:'Contact the business',contactText:'Send a note and the business will follow up with you.',subscriptionTitle:'Ask about a plan',
      subscriptionText:'Send a plan request for follow-up. No recurring billing is activated.',
      date:'Preferred time',plan:'Plan',choosePlan:'Choose a plan',sendRequest:'Send request',required:'Please complete the required fields.',
      confirmation:'Request received',reference:'Reference',received:'Received',unpaid:'Unpaid',successOrder:'Your unpaid order request was recorded. No payment was collected.',
      successRequest:'Your request was sent to the business. This is not a booking or subscription confirmation.',
      retryUncertain:'We could not confirm the result. Retry to send the same request without creating a duplicate.',
      genericError:'The request could not be completed. Check your connection and try again.',stockError:'Requested quantity exceeds availability.',
      requestError:'Could not send this request. Check your details and retry.',backToCatalog:'Back to catalog',
      PHYSICAL:'Product',DIGITAL:'Digital',SERVICE:'Service',SUBSCRIPTION_PLAN:'Plan',STORE:'Store catalog',
      BOOKING_APP:'Booking requests',CRM_SYSTEM:'Contact',SAAS_SYSTEM:'Plan requests',emptyProducts:'There are no published catalog items.',
      noPlan:'No plans are available right now.',safeTitle:'A clear next step',noBilling:'No payment or recurring billing takes place on this page.',
      quantity:'Quantity',datePast:'Choose a time in the future.',phoneHelp:'Enter a number the business can reach you on.',
      slugMissing:'This link does not include a store identifier.'
    }
  };
  const t = key => (strings[state.locale] || strings.ar)[key] || key;
  const esc = value => String(value == null ? '' : value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function readLocale() {
    try { return localStorage.getItem('thanarah.public-locale') || localStorage.getItem('thanarah.ui-language') || 'ar'; }
    catch (_) { return 'ar'; }
  }
  function setLocale(locale) {
    state.locale = locale === 'en' ? 'en' : 'ar';
    document.documentElement.lang=state.locale; document.documentElement.dir=state.locale==='ar'?'rtl':'ltr';
    try { localStorage.setItem('thanarah.public-locale',state.locale); localStorage.setItem('thanarah.ui-language',state.locale); } catch (_) {}
    window.dispatchEvent(new CustomEvent('thanarah:locale-changed',{detail:{locale:state.locale}}));
    render();
  }
  function localeButton() { return `<button class="st-btn st-lang" type="button" data-action="language">${state.locale==='ar'?'English':'العربية'}</button>`; }
  function money(value) { return `${new Intl.NumberFormat(state.locale==='ar'?'ar-SA':'en',{maximumFractionDigits:2}).format(Number(value||0))} ${t('currency')}`; }
  function safeColor(value) { return /^#[0-9a-f]{6}$/i.test(value||'') ? value : '#20563c'; }
  function escapeSlug() { return encodeURIComponent(new URLSearchParams(location.search).get('slug') || ''); }
  function localeFormat(value) { return value ? new Intl.DateTimeFormat(state.locale==='ar'?'ar-SA':'en',{dateStyle:'medium',timeStyle:'short'}).format(new Date(value)) : '—'; }
  function base(inner, header) {
    root.innerHTML = `<header class="st-public-head"><div class="st-wrap st-public-top"><a class="st-brand" href="/"><img src="/assets/logo-mark.svg" alt=""><span><b>${esc(state.store?.name || t('studio'))}</b><small>THANARAH · STUDIO</small></span></a>${localeButton()}</div></header>
      <div class="st-wrap st-main">${header || ''}${inner}<div class="st-toast-region" aria-live="polite"></div></div>`;
  }
  function skeleton() {
    root.innerHTML=`<div class="st-state"><div class="st-state-card"><img src="/assets/logo-mark.svg" alt=""><div class="st-skeleton" style="width:55%"></div><div class="st-skeleton" style="width:82%"></div><p>${esc(t('loading'))}</p></div></div>`;
  }
  function toast(message, error) {
    const region=root.querySelector('.st-toast-region'); if(!region)return;
    const el=document.createElement('div');el.className=`st-toast${error?' is-error':''}`;el.setAttribute('role',error?'alert':'status');el.textContent=message;region.append(el);setTimeout(()=>el.remove(),4200);
  }
  function statusError(message, retry) {
    base(`<section class="st-state"><div class="st-state-card"><img src="/assets/logo-mark.svg" alt=""><span class="st-eyebrow">THANARAH STUDIO</span><h1>${esc(t('unavailable'))}</h1><p>${esc(message)}</p>${retry?`<button class="st-btn st-btn-primary" data-action="retry" type="button">${esc(t('tryAgain'))}</button>`:''}</div></section>`);
  }
  function updateCart(productId, delta) {
    const product=state.products.find(p=>String(p.id)===String(productId)); if(!product)return;
    const current=Number(state.cart[productId]||0), stock=Number(product.stock);
    const next=Math.max(0,Math.min(Number.isFinite(stock)?stock:99,current+delta));
    if(next===current && delta>0){toast(t('stockError'),true);return;}
    if(next===0) delete state.cart[productId]; else state.cart[productId]=next;
    render();
  }
  function cartLines() {
    return Object.entries(state.cart).map(([id,quantity])=>{
      const p=state.products.find(item=>String(item.id)===id); return p?{product:p,quantity}:null;
    }).filter(Boolean);
  }
  function total() { return cartLines().reduce((sum,line)=>sum+Number(line.product.priceSar||0)*line.quantity,0); }
  function productGrid() {
    const products=state.products.filter(p=>p.published!==false);
    if(!products.length)return `<div class="st-empty"><div class="st-empty-inner"><h3>${esc(t('emptyProducts'))}</h3></div></div>`;
    return `<div class="st-products">${products.map(p=>{
      const quantity=Number(state.cart[p.id]||0), stock=Number(p.stock);
      return `<article class="st-product">${p.imageUrl?`<img src="${esc(p.imageUrl)}" alt="" loading="lazy" style="width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:12px">`:''}<span class="st-kind">${esc(t(p.kind))}</span><h3>${esc(p.name)}</h3>${p.description?`<p>${esc(p.description)}</p>`:''}<div class="st-product-bottom"><div><strong class="st-price">${esc(money(p.priceSar))}</strong>${p.kind==='SERVICE'?'':`<div class="st-muted">${esc(t('available'))}: ${esc(p.stock ?? '—')}</div>`}</div><button class="st-btn st-btn-primary st-btn-sm" type="button" data-add="${esc(p.id)}" ${Number.isFinite(stock)&&stock<=quantity?'disabled':''}>${esc(quantity?t('add'):`＋ ${t('add')}`)}</button></div></article>`;
    }).join('')}</div>`;
  }
  function cartMarkup() {
    const lines=cartLines();
    return `<aside class="st-card st-cart" id="store-cart"><h2>${esc(t('cart'))}</h2>${lines.length?lines.map(({product:p,quantity})=>`<div class="st-cart-line"><span>${esc(p.name)}<br><small>${esc(money(p.priceSar))}</small></span><span class="st-qty"><button type="button" data-qty="${esc(p.id)}" data-delta="-1" aria-label="${esc(t('remove'))}">−</button><b>${quantity}</b><button type="button" data-qty="${esc(p.id)}" data-delta="1" aria-label="${esc(t('add'))}" ${Number.isFinite(Number(p.stock))&&quantity>=Number(p.stock)?'disabled':''}>+</button></span></div>`).join(''):`<p class="st-muted">${esc(t('emptyCart'))}</p>`}
    ${lines.length?`<div class="st-cart-total"><span>${esc(t('subtotal'))}</span><span>${esc(money(total()))}</span></div><p class="st-footnote">${esc(t('orderHint'))}</p>
      <form id="order-form"><label class="st-field"><span>${esc(t('customer'))}</span><input class="st-input" name="customerName" autocomplete="name" required maxlength="120"></label>
      <label class="st-field"><span>${esc(t('phone'))}</span><input class="st-input" name="customerPhone" autocomplete="tel" type="tel" dir="ltr" required maxlength="40"><small class="st-help">${esc(t('phoneHelp'))}</small></label>
      <label class="st-field"><span>${esc(t('notes'))}</span><textarea class="st-textarea" name="notes" maxlength="1000"></textarea></label>
      ${state.formError?`<p class="st-form-error" role="alert">${esc(state.formError)}</p>`:''}<button class="st-btn st-btn-primary" type="submit" style="width:100%" ${state.busy?'disabled':''}>${esc(state.busy?t('loading'):t('sendOrder'))}</button></form>`:''}</aside>`;
  }
  function requestForm() {
    const kind=state.store.kind, booking=kind==='BOOKING_APP', saas=kind==='SAAS_SYSTEM';
    const plans=state.products.filter(p=>p.kind==='SUBSCRIPTION_PLAN'&&p.published!==false&&Number(p.stock)>0);
    const heading=booking?t('bookingTitle'):saas?t('subscriptionTitle'):t('contactTitle');
    const description=booking?t('bookingText'):saas?t('subscriptionText'):t('contactText');
    return `<section class="st-card st-panel"><h2>${esc(heading)}</h2><p class="st-lead">${esc(description)}</p><form id="request-form" style="margin-top:18px">
      <label class="st-field"><span>${esc(t('customer'))}</span><input class="st-input" name="name" autocomplete="name" required maxlength="120"></label>
      <label class="st-field"><span>${esc(t('phone'))}</span><input class="st-input" name="phone" autocomplete="tel" type="tel" dir="ltr" required maxlength="40"><small class="st-help">${esc(t('phoneHelp'))}</small></label>
      ${booking?`<label class="st-field"><span>${esc(t('date'))}</span><input class="st-input" name="scheduledAt" type="datetime-local" required></label>`:''}
      ${saas?`<label class="st-field"><span>${esc(t('plan'))}</span><select class="st-select" name="planId" required><option value="">${esc(t('choosePlan'))}</option>${plans.map(p=>`<option value="${esc(p.id)}">${esc(p.name)} — ${esc(money(p.priceSar))}</option>`).join('')}</select>${plans.length?'':`<small class="st-help">${esc(t('noPlan'))}</small>`}</label>`:''}
      <label class="st-field"><span>${esc(t('notes'))}</span><textarea class="st-textarea" name="notes" maxlength="1200"></textarea></label>
      <p class="st-footnote">${esc(booking?t('requestHint'):t('noBilling'))}</p>${state.formError?`<p class="st-form-error" role="alert">${esc(state.formError)}</p>`:''}
      <button class="st-btn st-btn-primary" type="submit" ${state.busy||saas&&!plans.length?'disabled':''}>${esc(state.busy?t('loading'):t('sendRequest'))}</button></form></section>`;
  }
  function confirmation() {
    if(!state.confirmation)return '';
    const c=state.confirmation;
    return `<section class="st-confirm"><span class="st-eyebrow">${esc(t('confirmation'))}</span><h2>${esc(t('confirmation'))}</h2><p>${esc(c.kind==='order'?t('successOrder'):t('successRequest'))}</p><p><strong>${esc(t('reference'))}: <bdi dir="ltr">${esc(c.reference||'—')}</bdi></strong></p><p>${esc(t('received'))}: ${esc(localeFormat(c.receivedAt))}${c.kind==='order'?` · ${esc(t('unpaid'))} · ${esc(money(c.totalSar))}`:''}</p><button class="st-btn st-btn-quiet" type="button" data-action="dismiss-confirm">${esc(t('backToCatalog'))}</button></section>`;
  }
  function storeRender() {
    if(state.loading){skeleton();return;}
    if(state.error){statusError(state.error,true);return;}
    if(!state.store){statusError(t('unavailableText'),false);return;}
    const color=safeColor(state.store.primaryColor);
    root.style.setProperty('--public-accent',color);
    const hero=`<section class="st-public-hero"><span class="st-public-label">${esc(t(state.store.kind)||'THANARAH STUDIO')}</span><h1>${esc(state.store.name)}</h1><p>${esc(state.store.tagline||'')}</p></section>`;
    let inner='';
    if(state.confirmation) inner=confirmation();
    else if(state.store.kind==='STORE') inner=`<div class="st-public-grid"><section><div class="st-content-head"><h2>${esc(t('products'))}</h2></div>${productGrid()}</section>${cartMarkup()}</div>`;
    else if(state.store.kind==='SAAS_SYSTEM') inner=`${state.products.length?`<section><div class="st-content-head"><h2>${esc(t('products'))}</h2></div>${productGrid()}</section>`:''}<div style="max-width:720px;margin:20px auto">${requestForm()}</div>`;
    else inner=`<div style="max-width:720px;margin-inline:auto">${requestForm()}</div>`;
    const footer=`<footer class="st-banner" style="margin-top:26px"><strong>${esc(t('safeTitle'))}</strong><br>${esc(state.store.kind==='STORE'?t('orderHint'):state.store.kind==='BOOKING_APP'?t('requestHint'):t('noBilling'))}</footer>`;
    base(`${hero}${inner}${footer}`);
  }
  async function loadStore() {
    const slug=new URLSearchParams(location.search).get('slug');
    if(!slug){state.loading=false;state.error=t('slugMissing');state.store=null;storeRender();return;}
    state.loading=true;state.error='';skeleton();
    try {
      const response=await fetch(`/api/v1/public/store/${encodeURIComponent(slug)}`,{credentials:'include',headers:{Accept:'application/json'}});
      const data=await response.json().catch(()=>null);
      if(!response.ok) throw new Error(data?.error?.message||data?.message||t('unavailableText'));
      state.store=data && data.store || null;state.products=data && Array.isArray(data.products)?data.products:[];
      if(!state.store) throw new Error(t('unavailableText'));
      state.loading=false;state.error='';
      // A clinic site's "order" button arrives with the chosen item already in the request.
      const wanted=new URLSearchParams(location.search).get('add');
      if(wanted && state.products.some(p=>String(p.id)===wanted)) state.cart={[wanted]:1};
    } catch(error) {state.loading=false;state.error=error.message||t('unavailableText');}
    storeRender();
    if(Object.keys(state.cart).length) document.getElementById('store-cart')?.scrollIntoView({block:'nearest'});
  }
  function createRequestId() { return window.crypto&&typeof window.crypto.randomUUID==='function'?window.crypto.randomUUID():null; }
  async function postPublic(path, body) {
    const response=await fetch(path,{method:'POST',credentials:'include',headers:{'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify(body)});
    const payload=await response.json().catch(()=>null);
    if(!response.ok) {
      const error=new Error(payload?.error?.message||payload?.message||t('genericError'));
      error.status=response.status; throw error;
    }
    return payload;
  }
  function buildOrderBody(form) {
    const fd=new FormData(form), lines=cartLines();
    const items=lines.map(line=>({productId:line.product.id,quantity:line.quantity}));
    return {requestId:createRequestId(),customerName:String(fd.get('customerName')||'').trim(),customerPhone:String(fd.get('customerPhone')||'').trim(),notes:String(fd.get('notes')||'').trim(),items};
  }
  async function submitOrder(form) {
    if(!cartLines().length){state.formError=t('emptyCart');storeRender();return;}
    if(!state.pending) {
      const body=buildOrderBody(form);
      if(!body.requestId){state.formError=t('genericError');storeRender();return;}
      state.pending={body,slug:new URLSearchParams(location.search).get('slug')};
    }
    const snapshot=state.pending; state.busy=true;state.formError='';storeRender();
    try {
      const result=await postPublic(`/api/v1/public/store/${encodeURIComponent(snapshot.slug)}/orders`,snapshot.body);
      state.confirmation={kind:'order',...result};state.pending=null;state.cart={};state.busy=false;state.formError='';
    } catch(error) {
      state.busy=false;
      state.formError=(error.status>=500||!error.status)?t('retryUncertain'):(error.message||t('genericError'));
    }
    storeRender();
  }
  function buildRequestBody(form) {
    const fd=new FormData(form), body={requestId:createRequestId(),name:String(fd.get('name')||'').trim(),phone:String(fd.get('phone')||'').trim(),notes:String(fd.get('notes')||'').trim()};
    if(state.store.kind==='BOOKING_APP') {
      const value=String(fd.get('scheduledAt')||''), date=new Date(value);
      if(!value||Number.isNaN(date.getTime())||date.getTime()<=Date.now()) throw new Error(t('datePast'));
      body.scheduledAt=date.toISOString();
    }
    if(state.store.kind==='SAAS_SYSTEM') body.planId=String(fd.get('planId')||'');
    return body;
  }
  async function submitRequest(form) {
    if(!state.requestPending) {
      try {
        const body=buildRequestBody(form);
        if(!body.requestId)throw new Error(t('genericError'));
        state.requestPending={body,slug:new URLSearchParams(location.search).get('slug')};
      } catch(error) {state.formError=error.message||t('required');storeRender();return;}
    }
    const snapshot=state.requestPending;state.busy=true;state.formError='';storeRender();
    try {
      const result=await postPublic(`/api/v1/public/store/${encodeURIComponent(snapshot.slug)}/requests`,snapshot.body);
      state.confirmation={kind:'request',...result};state.requestPending=null;state.busy=false;state.formError='';
    } catch(error) {
      state.busy=false;
      state.formError=(error.status>=500||!error.status)?t('retryUncertain'):(error.message||t('requestError'));
    }
    storeRender();
  }
  root.addEventListener('click',event=>{
    const btn=event.target.closest('button');if(!btn)return;
    if(btn.dataset.action==='language'){setLocale(state.locale==='ar'?'en':'ar');return;}
    if(btn.dataset.action==='retry'){loadStore();return;}
    if(btn.dataset.action==='dismiss-confirm'){state.confirmation=null;state.formError='';storeRender();return;}
    if(btn.dataset.add){updateCart(btn.dataset.add,1);return;}
    if(btn.dataset.qty){updateCart(btn.dataset.qty,Number(btn.dataset.delta));return;}
  });
  root.addEventListener('submit',event=>{
    const form=event.target;if(!(form instanceof HTMLFormElement))return;
    if(form.id==='order-form'){event.preventDefault();submitOrder(form);}
    if(form.id==='request-form'){event.preventDefault();submitRequest(form);}
  });
  window.addEventListener('thanarah:locale-changed',event=>{
    const locale=event.detail&&(event.detail.locale||event.detail.language);
    if(locale&&['ar','en'].includes(locale)&&locale!==state.locale){state.locale=locale;document.documentElement.lang=locale;document.documentElement.dir=locale==='ar'?'rtl':'ltr';storeRender();}
  });
  window.addEventListener('storage',event=>{if(event.key==='thanarah.public-locale'&&event.newValue&&event.newValue!==state.locale){state.locale=event.newValue;storeRender();}});
  loadStore();
})();
