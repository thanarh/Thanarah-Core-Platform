(function(){
 'use strict';
 const app=document.getElementById('app'),A=window.JourneyApi;
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const labels=Object.freeze(Object.fromEntries(['DRAFT','SUBMITTED','CHANGES_REQUESTED','REJECTED','APPROVED','ACTIVE','DELIVERED','CANCELLED'].map(status=>[status,window.JourneyFormat.orderStatus(status)])));
  const op=()=>crypto.randomUUID(),money=window.JourneyFormat.money,eventLabel=window.JourneyFormat.eventAction;
 let meData=null,activeOrder=null,detail=null,catalog=null,operation=null,detailId=null;
  function toggleCustomerPassword(input,button){
   const reveal=input.type==='password';
   input.type=reveal?'text':'password';
   button.textContent=reveal?'إخفاء':'إظهار';
   button.setAttribute('aria-pressed',String(reveal));
   button.setAttribute('aria-label',reveal?'إخفاء كلمة المرور':'إظهار كلمة المرور');
   input.focus?.({preventScroll:true});
  }
 function filterCustomerOrders(orders,filter='all'){
  const groups={action:['DRAFT','CHANGES_REQUESTED'],review:['SUBMITTED','APPROVED'],active:['ACTIVE','DELIVERED'],closed:['REJECTED','CANCELLED']};
  return filter==='all'?orders:orders.filter(order=>groups[filter]?.includes(order.status));
 }
 function isOpenOrder(order){return order?.open===true||['DRAFT','CHANGES_REQUESTED','SUBMITTED','APPROVED','ACTIVE'].includes(order?.status)}
 function primaryOrderAction(orders){
  const open=orders.find(isOpenOrder);
  if(open)return{type:'open',orderId:open._id};
  const delivered=orders.filter(order=>order.status==='DELIVERED').slice().sort((left,right)=>(Date.parse(right.deliveredAt||right.updatedAt||right.createdAt||'')||0)-(Date.parse(left.deliveredAt||left.updatedAt||left.createdAt||'')||0))[0];
  if(delivered)return{type:'renew',orderId:delivered._id,packageCode:delivered.packageCode};
  return{type:'new'};
 }
 function configurePrimaryOrderButton(orders){
  const button=document.getElementById('new-order'),action=primaryOrderAction(orders);
  if(!button||action.type==='new')return;
  button.id=action.type==='open'?'open-current-order':'renew-latest-order';
  button.textContent=action.type==='open'?'متابعة الطلب المفتوح':'بدء تجديد';
  button.dataset.orderId=action.orderId;
 }
 function customerOrderRows(orders,filter='all'){
  const visible=filterCustomerOrders(orders,filter);
  if(!visible.length)return `<div class="empty">${orders.length?'لا توجد طلبات تطابق هذه التصفية.':'لا توجد طلبات حتى الآن. ابدأ بطلب جديد عند جاهزيتك.'}</div>`;
  return visible.map(o=>`<div class="row"><div><div class="row-title">${esc(o.packageCode)} ${o.preliminary?'<span class="tag warn">أولي</span>':''} <span class="tag ${o.status==='CHANGES_REQUESTED'?'warn':''}">${labels[o.status]||esc(o.status)}</span></div><div class="text-muted">${o.purpose==='RENEWAL'?'طلب تجديد · دورة مراجعة جديدة':'طلب جديد'}${o.term?' · '+termLabel(o.term):''} · ${new Date(o.updatedAt||o.createdAt).toLocaleDateString('ar-SA')}</div></div><button class="btn outline small" data-open="${esc(o._id)}">التفاصيل</button></div>`).join('');
 }
 function customerDashboardMarkup(data=meData){
  const orders=Array.isArray(data?.orders)?data.orders:[];
  const needsAction=orders.filter(order=>['DRAFT','CHANGES_REQUESTED'].includes(order.status)).length;
  const inReview=orders.filter(order=>['SUBMITTED','APPROVED'].includes(order.status)).length;
   return `<section class="customer-dashboard-summary" aria-label="ملخص حساب العميل"><article class="customer-summary-card"><span>إجمالي الطلبات</span><strong>${orders.length}</strong><small>كل طلباتك وتجديداتك</small></article><article class="customer-summary-card ${needsAction?'needs-action':''}"><span>تحتاج إلى إجراء</span><strong>${needsAction}</strong><small>مسودات أو استكمال مطلوب</small></article><article class="customer-summary-card"><span>قيد المتابعة</span><strong>${inReview}</strong><small>طلبات يراجعها فريق ثنارة</small></article></section>`;
 }
 function customerClinicAccountsMarkup(data=meData){
  const clinics=Array.isArray(data?.clinicAccounts)?data.clinicAccounts:[];
  if(!clinics.length)return'';
  const date=value=>value?esc(new Date(value).toLocaleDateString('ar-SA')):'غير محدد';
  const domainLabel=domain=>({
   PENDING_DNS:'بانتظار إثبات ملكية النطاق',
   OWNERSHIP_VERIFIED:'ملكية النطاق مثبتة؛ جاهزية النشر غير مؤكدة',
   RENDER_NOT_CONFIGURED:'ملكية النطاق مثبتة؛ ربط Render غير مهيأ',
   RENDER_DNS_PENDING:'Render مربوط؛ بانتظار توجيه DNS',
   RENDER_VERIFIED:'Render أكد DNS وأصدر شهادة HTTPS',
   RENDER_ERROR:'تعذر إكمال الربط مع Render',
  }[domain?.status]||'لا يوجد نطاق خاص مربوط');
  return `<section class="customer-clinic-accounts" aria-labelledby="customer-clinics-heading"><div class="customer-clinic-accounts-heading"><div><span class="eyebrow">لوحة العيادات</span><h2 id="customer-clinics-heading">مرحبًا بك في مساحات عياداتك</h2><p>اشتراك كل عيادة وموقعها وحالة نطاقها من مكان واحد.</p></div></div><div class="customer-clinic-accounts-grid">${clinics.map(clinic=>{const start=clinic.subscription?.startsAt,end=clinic.subscription?.endsAt,duration=start&&end?Math.max(0,Math.ceil((new Date(end)-new Date(start))/86400000))+' يوم':'غير محددة';return `<article class="customer-clinic-account"><div class="customer-clinic-account-head"><div><span class="eyebrow">عيادة</span><h3>${esc(clinic.clinicName||'عيادتك')}</h3></div><span class="tag">${clinic.subscription?.status==='ACTIVE'?'اشتراك نشط':esc(clinic.subscription?.status||'حالة الاشتراك غير متاحة')}</span></div><dl class="customer-clinic-account-details"><div><dt>الباقة</dt><dd>${esc(clinic.packageName||'غير محددة')}${clinic.subscription?.planName?`<small>${esc(clinic.subscription.planName)}</small>`:''}</dd></div><div><dt>بداية الاشتراك</dt><dd>${date(start)}</dd></div><div><dt>نهاية الاشتراك</dt><dd>${clinic.term==='LIFETIME'?'لا تنتهي':date(end)}</dd></div><div><dt>المدة المسجلة</dt><dd>${esc(clinic.term?termLabel(clinic.term):duration)}</dd></div><div><dt>النطاق</dt><dd>${esc(domainLabel(clinic.domain))}${clinic.domain?.hostname?`<small dir="ltr">${esc(clinic.domain.hostname)}</small>`:''}${clinic.domain?.dnsTarget?`<small>هدف CNAME: <span dir="ltr">${esc(clinic.domain.dnsTarget)}</span></small>`:''}</dd></div></dl><div class="customer-clinic-account-actions">${clinic.website?.status==='PUBLISHED'&&clinic.website.publicPath?`<a class="btn outline small" href="${esc(clinic.website.publicPath)}" target="_blank" rel="noopener noreferrer">فتح الموقع المنشور</a>`:''}<button class="btn primary small" type="button" data-open-clinic-order="${esc(clinic.orderId)}">تفاصيل حساب العيادة</button></div></article>`}).join('')}</div></section>`;
 }
 function configuredPackages(data){
   const priority=['Main'];
   return (Array.isArray(data?.packages)?data.packages:[])
    .filter(item=>item.published===true&&(String(item.description||'').trim()||(Array.isArray(item.features)&&item.features.some(feature=>String(feature).trim()))))
    .sort((a,b)=>{
     const left=priority.indexOf(a.code),right=priority.indexOf(b.code);
     if(left<0&&right<0)return 0;
     if(left<0)return 1;
     if(right<0)return -1;
     return left-right;
    });
 }
 function catalogOrderIssue(data,isRenewal=false){
  if(!data?.ordersOpen&&!isRenewal)return 'استقبال الطلبات الجديدة غير متاح حاليًا.';
  if(!String(data.termsText||'').trim())return 'لم تُنشر شروط تقديم الطلب بعد، لذلك لا يمكن إنشاء طلب قابل للإرسال.';
  if(!configuredPackages(data).length)return 'لم تُنشر تفاصيل أي باقة بعد، لذلك لا يمكن اختيار باقة الآن.';
  return null;
 }
 function finalTermsSectionMarkup(order){
  if(!order.preliminary||!order.finalTerms||!['SUBMITTED','APPROVED','ACTIVE','DELIVERED'].includes(order.status))return '';
  const terms=order.finalTerms;
  const accepted=Boolean(terms.acceptedAt&&terms.acceptedBy&&terms.acceptedVersion===terms.version);
   return `<section class="customer-document-checklist customer-final-terms" aria-labelledby="final-terms-heading"><span class="customer-final-terms-eyebrow">${accepted?'تم تسجيل الموافقة':'اختياري — لا يوقف التفعيل'}</span><h3 id="final-terms-heading">الشروط النهائية · الإصدار ${esc(terms.version)}</h3><div class="legal">${esc(terms.text)}</div>${accepted?`<p class="statusline" role="status">تم تسجيل موافقتك على هذا الإصدار في ${esc(new Date(terms.acceptedAt).toLocaleString('ar-SA'))}.</p>`:`<p class="text-muted">موافقتك على هذه الشروط اختيارية ولا تمنع تجهيز أو تفعيل حساب العيادة.</p>${order.status==='SUBMITTED'?`<form id="accept-final-terms" class="stack"><label class="check"><input type="checkbox" name="accepted"><span>اختياري: قرأت الشروط النهائية أعلاه وأوافق عليها لهذا الطلب.</span></label><div id="final-terms-status" role="alert" aria-live="polite"></div><button class="btn primary" type="submit">أوافق على الشروط النهائية</button></form>`:''}`}</section>`;
 }
 function documentRequirementsMarkup(order,documents){
  const requirements=Array.isArray(order.requirements)?order.requirements:[];
   if(!requirements.length)return '';
   return `<section class="customer-document-checklist"><h3>متطلبات مستندات العيادة</h3><p class="text-muted">تظهر حالة آخر نسخة رفعتها لكل مستند.</p><div class="customer-document-list">${requirements.map(requirement=>{
    const latest=(documents||[]).filter(document=>document.key===requirement.key).slice().sort((a,b)=>(Date.parse(b.createdAt||b.updatedAt||'')||0)-(Date.parse(a.createdAt||a.updatedAt||'')||0))[0];
    const status=latest?.status==='APPROVED'?'مقبول':latest?.status==='PENDING'?'بانتظار المراجعة':latest?.status==='REJECTED'?'مطلوب استكمال':latest?'حالة غير معروفة':requirement.required?'مطلوب رفعه':'اختياري — لم يُرفع';
    return `<div class="customer-document-item"><div><b>${esc(requirement.label||requirement.key)}</b><small>${requirement.required?'مطلوب':'اختياري'}${latest?.fileName?` · ${esc(latest.fileName)}`:''}</small>${latest?.reason?`<p class="text-muted">${esc(latest.reason)}</p>`:''}</div><span class="tag ${latest?.status==='REJECTED'?'warn':''}">${status}</span></div>`;
  }).join('')}</div></section>`;
 }
 function orderProgressMarkup(order){
  const status=order.status;
  const currentStep={DRAFT:1,CHANGES_REQUESTED:1,SUBMITTED:2,APPROVED:3,ACTIVE:4}[status];
  const steps=[
   {label:'إنشاء الطلب',complete:true},
   {label:'بيانات العيادة والمستندات',complete:['SUBMITTED','APPROVED','ACTIVE','DELIVERED','REJECTED'].includes(status)},
   {label:'مراجعة فريق ثنارة',complete:['APPROVED','ACTIVE','DELIVERED','REJECTED'].includes(status)},
   {label:'تجهيز التفعيل',complete:['ACTIVE','DELIVERED'].includes(status)},
   {label:'استلام حساب العيادة',complete:status==='DELIVERED'},
  ];
  return `<ol class="customer-order-progress" aria-label="مراحل الطلب">${steps.map((step,index)=>`<li class="${step.complete?'is-complete':''} ${currentStep===index?'is-current':''}" ${currentStep===index?'aria-current="step"':''}><span class="customer-order-progress-dot" aria-hidden="true">${step.complete?'✓':String(index+1).padStart(2,'0')}</span><span class="customer-order-progress-label">${esc(step.label)}</span><small>${step.complete?'مكتمل':currentStep===index?'الخطوة الحالية':status==='REJECTED'&&index===3?'الطلب مرفوض':'لاحقًا'}</small></li>`).join('')}</ol>`;
 }
  window.addEventListener?.('thanarah:authenticated',event=>{if(event.detail.audience==='customer')void loadPortal().catch(handlePortalError)});
 window.addEventListener?.('thanarah:auth-changed',event=>{
  if(event.detail?.authenticated===false&&meData&&document.querySelector('.customer-workspace')){
   meData=null;activeOrder=null;detail=null;auth('login');
  }
 });
 const toast=(msg,bad=false)=>{let e=document.createElement('div');e.className='toast'+(bad?' bad':'');e.setAttribute('role',bad?'alert':'status');e.setAttribute('aria-live',bad?'assertive':'polite');e.textContent=bad&&operation&&!msg.includes(operation.id)?`${msg} مرجع إعادة المحاولة: ${operation.id}`:msg;document.body.append(e);setTimeout(()=>e.remove(),6000)};
 function operationCall(key,fn){if(operation&&operation.key!==key)throw Object.assign(new Error('هناك عملية سابقة غير مؤكدة. أعد المحاولة بالبيانات نفسها أولًا.'),{status:503});if(!operation)operation={key,id:op()};const operationId=operation.id;return fn(operationId).then(result=>{if(operation?.id===operationId)operation=null;return result}).catch(e=>{if((e.status&&e.status<500)||e.code==='CUSTOMER_WHATSAPP_UNAVAILABLE')operation=null;throw e})}
 app.addEventListener('submit',async event=>{
  const form=event.target;
  if(!(form instanceof HTMLFormElement)||form.id!=='accept-final-terms')return;
  event.preventDefault();
  const checkbox=form.querySelector('[name="accepted"]'),button=form.querySelector('button[type="submit"]'),status=form.querySelector('#final-terms-status');
  if(!checkbox?.checked){if(status)status.textContent='ضع علامة الموافقة بعد قراءة الشروط.';return}
  if(!activeOrder?.finalTerms){if(status)status.textContent='الشروط النهائية غير متاحة؛ حدّث الطلب.';return}
  if(!button)return;
  button.disabled=true;
  try{
   await operationCall(`action:${detailId}:accept_final_terms`,id=>A.customerAction(detailId,{operationId:id,version:activeOrder.version,action:'accept_final_terms',acceptedFinalTermsVersion:activeOrder.finalTerms.version}));
   toast('تم تسجيل موافقتك على الشروط النهائية.');
   await openOrder(detailId);
   await loadMe();
  }catch(error){if(status)status.textContent=error.message||'تعذر تسجيل الموافقة.';toast(error.message||'تعذر تسجيل الموافقة.',true)}
  finally{button.disabled=false}
 });
  function appbar(){return `<header class="appbar"><div class="wrap appbar-inner"><a class="brand" href="/customer/"><img src="/assets/logo-mark.svg" alt=""><span>ثنارة<small>حساب العيادة</small></span></a><div class="customer-workspace-actions"><div class="customer-workspace-menu-wrap"><button class="customer-workspace-menu-toggle" type="button" data-customer-workspace-toggle aria-expanded="false" aria-controls="customer-workspace-menu" aria-label="فتح قائمة مساحة العميل"><span class="customer-workspace-menu-glyph" aria-hidden="true"><i></i><i></i><i></i></span></button><nav class="customer-workspace-menu" id="customer-workspace-menu" aria-label="صفحات مساحة العميل" hidden><a href="#customer-overview">نظرة عامة</a><a href="#customer-orders">طلباتي</a><a class="customer-projects-shortcut" href="/projects/">مشاريعي والتعديلات التقنية</a><a href="#profile-panel">ملف المنشأة</a><a href="#customer-verification">حالة التحقق</a><button type="button" data-customer-workspace-action="primary-step">الخطوة التالية</button><a href="/services/">الخدمات</a><a href="/packages/">الباقات</a><a href="/contact/">الدعم والتواصل</a><a href="/welcome/">الرئيسية</a></nav></div><a class="btn outline small" href="/welcome/">العودة للخدمات</a> <button class="btn outline small" id="logout">خروج</button></div></div></header>`}
  function closeCustomerWorkspaceMenu(restoreFocus=false){const toggle=document.querySelector('[data-customer-workspace-toggle]'),menu=document.getElementById('customer-workspace-menu');if(!toggle||!menu||menu.hidden)return;menu.hidden=true;toggle.setAttribute('aria-expanded','false');toggle.setAttribute('aria-label','فتح قائمة مساحة العميل');if(restoreFocus)toggle.focus({preventScroll:true})}
  document.addEventListener('click',event=>{const target=event.target instanceof Element?event.target:null;if(!target)return;const toggle=target.closest('[data-customer-workspace-toggle]');if(toggle){const menu=document.getElementById('customer-workspace-menu'),open=toggle.getAttribute('aria-expanded')==='true';if(!menu)return;menu.hidden=open;toggle.setAttribute('aria-expanded',String(!open));toggle.setAttribute('aria-label',open?'فتح قائمة مساحة العميل':'إغلاق قائمة مساحة العميل');if(!open)menu.querySelector('a,button')?.focus({preventScroll:true});return}const action=target.closest('[data-customer-workspace-action="primary-step"]');if(action){closeCustomerWorkspaceMenu();document.querySelector('.page-title .btn.primary')?.click();return}if(target.closest('#customer-workspace-menu a')){closeCustomerWorkspaceMenu();return}if(!target.closest('.customer-workspace-menu-wrap'))closeCustomerWorkspaceMenu()});
  document.addEventListener('keydown',event=>{if(event.key==='Escape')closeCustomerWorkspaceMenu(true)});
  function setupCustomerNavigation(){const main=app.querySelector('main.app-main');if(!main)return;main.id='customer-overview';const orders=main.querySelector('.grid-main > .stack > .panel');if(orders)orders.id='customer-orders';const verification=main.querySelector('.grid-main > aside > .panel:not(.customer-profile-panel)');if(verification)verification.id='customer-verification'}
  function auth(mode='login',error=''){
   const registering=mode==='register';
   app.innerHTML=`<main class="auth"><aside class="auth-side"><a href="/welcome/" class="brand" style="color:inherit"><img src="/assets/logo-mark.svg"><span>ثنارة<small style="color:#bdd1c5">مسار تأسيس العيادة</small></span></a><div><span class="eyebrow" style="color:#c5d89b">مساحة آمنة لمتابعة طلبك</span><h1>${registering?'خطوتك الأولى تبدأ بحسابك.':'كل تفاصيل طلب عيادتك، في مكان واحد.'}</h1><p>تابع المراجعة، المستندات، الفواتير المرتبطة، وإقرار الاستلام. لا نطلب منك مشاركة كلمة المرور خارج هذه الصفحة.</p></div><small>ثنارة · حساب العميل</small></aside><section class="auth-main"><form class="auth-form" id="auth-form"><span class="eyebrow">${registering?'حساب جديد':'مرحبًا بعودتك'}</span><h2>${registering?'إنشاء حساب العيادة':'تسجيل الدخول'}</h2><p class="text-muted">${registering?'الحساب ينشئ هوية دخول ومساحة عميل فقط؛ لا يفعّل عيادة تلقائيًا.':'استخدم بيانات حسابك لمتابعة الطلبات.'}</p>${error?`<div class="statusline" role="alert">${esc(error)}</div>`:''}${registering?`<div class="field"><label for="auth-fullname">الاسم الكامل</label><input id="auth-fullname" class="input" name="fullName" required autocomplete="name"></div>`:''}<div class="field"><label for="auth-email">البريد الإلكتروني</label><input id="auth-email" class="input" type="email" name="email" required autocomplete="email"></div>${registering?'<p>سنرسل رابطًا لتأكيد البريد وتعيين كلمة المرور.</p>':`<div class="field"><label for="auth-password">كلمة المرور</label><div class="customer-password-input"><input id="auth-password" class="input" type="password" name="password" required autocomplete="${registering?'new-password':'current-password'}" minlength="${registering?'12':'1'}"><button id="auth-password-toggle" class="btn outline small customer-password-toggle" type="button" aria-label="إظهار كلمة المرور" aria-pressed="false">إظهار</button></div></div><a href="/account/">نسيت كلمة المرور؟ تأكيد البريد</a>`}<div class="auth-error" role="alert">${error?esc(error):''}</div><p class="retry-ref text-muted" aria-live="polite"></p><button class="btn primary" type="submit">${registering?'إنشاء الحساب':'دخول'}</button><p class="text-muted" style="margin-top:18px">${registering?'لديك حساب؟':'ليس لديك حساب؟'} <a class="muted-link" href="?mode=${registering?'login':'register'}">${registering?'تسجيل الدخول':'إنشاء حساب'}</a></p><a class="text-muted" href="/welcome/">استعراض الخدمات والباقات</a></form></section></main>`;
   const passwordInput=document.getElementById('auth-password');
   const passwordToggle=document.getElementById('auth-password-toggle');
   passwordToggle?.addEventListener('click',()=>toggleCustomerPassword(passwordInput,passwordToggle));
   document.getElementById('auth-form').onsubmit=async ev=>{ev.preventDefault();const form=ev.currentTarget,b=form.querySelector('button[type=submit]'),d=Object.fromEntries(new FormData(form));b.disabled=true;try{if(registering){await operationCall('register:'+d.email,id=>A.register({operationId:id,fullName:d.fullName,email:d.email}));auth('login','للحساب الجديد افتح رابط التأكيد في بريدك خلال 15 دقيقة. للحساب المسجل استخدم استعادة كلمة المرور.');return}else if(!await A.login(d.email,d.password))throw Error('تعذر تسجيل الدخول.');await loadPortal()}catch(e){const msg=registering&&(e.code==='CUSTOMER_ACCOUNT_CONFLICT'||e.status===409)?'تعذر إنشاء الحساب بهذه البيانات. تحقق منها أو جرّب تسجيل الدخول.':e.message||'تعذر إتمام العملية.';form.querySelector('.auth-error').textContent=msg;if(!e.status||e.status>=500){form.querySelector('.retry-ref').textContent='لم يتأكد الخادم من النتيجة. أعد المحاولة بالبيانات نفسها. مرجع العملية: '+(operation?.id||'');form.querySelectorAll('input').forEach(input=>{input.readOnly=true;input.setAttribute('aria-readonly','true')});b.textContent='إعادة المحاولة بالبيانات نفسها'}else{operation=null;form.querySelectorAll('input').forEach(input=>{input.readOnly=false;input.removeAttribute('aria-readonly')});b.textContent=registering?'إنشاء الحساب':'دخول'}}finally{b.disabled=false}};
  }
  function profileForm(p){p=p||{};let fields=[['legalName','الاسم القانوني للمنشأة'],['displayName','الاسم التجاري'],['registrationNumber','رقم السجل التجاري'],['taxNumber','الرقم الضريبي'],['city','المدينة'],['address','العنوان'],['contactName','اسم جهة التواصل'],['phoneE164','رقم الجوال وواتساب بصيغة دولية (+966…)']];return `<form id="profile-form" class="form-grid">${fields.map(([k,l])=>`<div class="field ${k==='address'?'span2':''}"><label for="profile-${k}">${l}</label><input id="profile-${k}" class="input" name="${k}" value="${esc(p[k]||'')}" ${k==='phoneE164'?'placeholder="+966500000001"':''} required></div>`).join('')}<p class="span2" id="profile-error" role="alert"></p><div class="span2 actions"><button class="btn primary">حفظ بيانات المنشأة</button><p class="retry-ref text-muted span2" aria-live="polite"></p></div></form>`}
 async function sendWhatsAppCode(){
  const button=document.getElementById('whatsapp'), consent=document.getElementById('wa-consent'), status=document.getElementById('wa-msg');
  if(!button||!consent?.checked){if(status)status.textContent='وافق على إرسال رسالة التحقق أولًا.';return}
  button.disabled=true;
  try{
   const result=await operationCall('whatsapp-send',id=>A.sendWhatsApp({operationId:id,consentAccepted:true}));
   operation=null;
   if(result.status==='VERIFIED'){toast('رقم الجوال متحقق بالفعل.');await loadPortal();return}
   status.innerHTML=`<p class="text-muted" role="status">قُبل طلب الإرسال إلى رقم ملفك. لم يؤكد ذلك وصول الرسالة. مرجع المتابعة: ${esc(result.requestId||'—')}.</p><form id="wa-verify-form" class="form-grid"><div class="field"><label for="wa-code">رمز التحقق المكوّن من ستة أرقام</label><input id="wa-code" name="code" class="input" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required></div><button class="btn primary" type="submit">تأكيد الرقم</button><p id="wa-verify-status" class="text-muted" role="status" aria-live="polite"></p></form>`;
   const form=document.getElementById('wa-verify-form');
   form.onsubmit=async event=>{
    event.preventDefault();
    const code=form.elements.code.value, submit=form.querySelector('button'), feedback=document.getElementById('wa-verify-status');
    submit.disabled=true;
    try{
     await operationCall('whatsapp-verify:'+result.challengeId,id=>A.verifyWhatsApp({operationId:id,challengeId:result.challengeId,code}));
     operation=null;toast('تم التحقق من رقم الجوال.');await loadPortal();
    }catch(error){feedback.textContent=error.message||'تعذر تأكيد الرمز.'}
    finally{submit.disabled=false}
   };
  }catch(error){
   button.textContent=operation?.key==='whatsapp-send'?'إعادة المحاولة بالمرجع نفسه':'إرسال رمز التحقق';
   status.textContent=(error.message||'تعذر طلب رمز التحقق.')+(operation?.id?` مرجع إعادة المحاولة: ${operation.id}`:'');
  }finally{button.disabled=Boolean(consent&&!consent.checked)}
 }
   function customerJourneyMarkup(data=meData){
    const account=data?.account||{},profile=account.profile||{},orders=Array.isArray(data?.orders)?data.orders:[];
    const required=['legalName','displayName','registrationNumber','taxNumber','city','address','contactName','phoneE164'];
    const profileComplete=required.every(key=>String(profile[key]||'').trim().length>0);
    const latest=orders.find(isOpenOrder)||orders.slice().sort((left,right)=>{
      const leftTime=Date.parse(left.updatedAt||left.createdAt||'')||0;
      const rightTime=Date.parse(right.updatedAt||right.createdAt||'')||0;
      return rightTime-leftTime;
    })[0]||null;
    const status=latest?.status||'';
    const sent=!!latest&&['SUBMITTED','CHANGES_REQUESTED','APPROVED','ACTIVE','DELIVERED','REJECTED'].includes(status);
    const reviewed=!!latest&&['CHANGES_REQUESTED','APPROVED','ACTIVE','DELIVERED','REJECTED'].includes(status);
    const accountReady=['ACTIVE','DELIVERED'].includes(status);
    const delivered=status==='DELIVERED';
    let action='profile',actionLabel='أكمل ملف المنشأة',hint='أدخل بيانات منشأتك أولًا لتسهيل متابعة الطلبات.';
    if(profileComplete){
      if(!latest||status==='CANCELLED'){
        action='new-order';actionLabel='ابدأ طلبك الأول';hint='اختر الباقة المناسبة وابدأ مسودة طلبك للمراجعة.';
      }else{
        action='open-order';actionLabel=status==='REJECTED'?'راجع قرار الطلب':status==='DELIVERED'?'عرض استلام العيادة':'تابع طلبك';
        hint=status==='DRAFT'?'أكمل تفاصيل الطلب والمستندات المطلوبة قبل إرساله.':
          status==='CHANGES_REQUESTED'?'راجع ملاحظات الفريق واستكمل المطلوب.':
          status==='SUBMITTED'?'استلم فريق ثنارة الطلب للمراجعة. لا يلزمك إجراء الآن؛ ستظهر أي ملاحظة مطلوبة هنا.':
          status==='APPROVED'?'اعتمد فريق ثنارة الطلب ويجهز الحساب. لا توجد خطوة مطلوبة منك الآن.':
          status==='ACTIVE'?'أصبح الحساب جاهزًا؛ افتح التفاصيل لمراجعة خطوة الاستلام.':
          status==='DELIVERED'?'تم تفعيل حسابك وإغلاق الطلب تلقائيًا؛ افتح لوحة العيادة وابدأ الاستخدام.':
          'افتح تفاصيل الطلب لمراجعة حالته.';
      }
    }
    const currentStep=!profileComplete?0:!latest||['DRAFT','CANCELLED'].includes(status)?1:
      ['SUBMITTED','CHANGES_REQUESTED'].includes(status)?2:status==='APPROVED'?3:status==='ACTIVE'?4:null;
    const steps=[
      {label:'ملف المنشأة',complete:profileComplete,owner:'إجراء العميل'},
      {label:'إرسال الطلب',complete:sent,owner:'إجراء العميل'},
      {label:'مراجعة فريق ثنارة',complete:reviewed,owner:'إجراء الفريق'},
      {label:'تجهيز حساب العيادة',complete:accountReady,owner:'إجراء الفريق'},
      {label:'استلام الحساب',complete:delivered,owner:'إجراء العميل'},
    ];
    const completed=steps.filter(step=>step.complete).length;
    const actionTitle=!profileComplete?'أكمل بيانات العيادة':!latest||status==='CANCELLED'?'اختر الباقة وأرسل طلبك':
      status==='DRAFT'?'أكمل طلبك وأرسله':status==='CHANGES_REQUESTED'?'استكمل ملاحظات فريق المراجعة':
      status==='SUBMITTED'?'طلبك لدى فريق المراجعة':status==='REJECTED'?'راجع قرار الطلب':
      status==='APPROVED'?'طلبك معتمد وجارٍ التجهيز':status==='ACTIVE'?'حساب العيادة جاهز للاستلام':
      status==='DELIVERED'?'اكتمل استلام حساب العيادة':'تابع تفاصيل طلبك';
      if(latest?.preliminary&&['SUBMITTED','CHANGES_REQUESTED','APPROVED'].includes(status))hint+=' عند إرسال الطلب ينشئ النظام العيادة والاشتراك بحالة تجهيز؛ لا تُصدر فاتورة ولا تُسجّل دفعة تلقائيًا.';
     return `<section class="customer-journey-card" aria-label="مسار طلب العيادة"><div class="customer-journey-intro"><span class="eyebrow">خطوتك التالية</span><h2>${esc(actionTitle)}</h2><p>${esc(hint)}</p><button id="customer-journey-next" class="btn primary" type="button" data-journey-action="${action}" ${latest&&action==='open-order'?`data-order-id="${esc(latest._id)}"`:''}>${esc(actionLabel)}</button></div><div class="customer-journey-track"><div class="customer-journey-track-head"><strong>تقدم الطلب</strong><span>${completed} من ${steps.length} مراحل</span></div><div class="customer-journey-meter" role="progressbar" aria-label="تقدم الطلب" aria-valuemin="0" aria-valuemax="${steps.length}" aria-valuenow="${completed}"><span style="width:${Math.round(completed/steps.length*100)}%"></span></div><ol class="customer-journey-steps">${steps.map((step,index)=>`<li class="${step.complete?'is-complete':''} ${currentStep===index?'is-current':''}" ${currentStep===index?'aria-current="step"':''}><span class="customer-journey-number" aria-hidden="true">${step.complete?'✓':String(index+1).padStart(2,'0')}</span><span>${esc(step.label)}</span><small>${step.complete?'مكتمل':currentStep===index?'الخطوة الحالية':step.owner}</small></li>`).join('')}</ol></div></section>`;
  }
   const packageArabicNames={
    Main:'Main',
    BookingOnline:'الحجز الإلكتروني',
    ClinicManagement:'إدارة العيادات',
    SmartAgent:'الموظف الذكي',
    IntegratedSystem:'النظام المتكامل',
    CompleteSystem:'النظام الشامل',
    Lite:'الباقة الأساسية (Lite)',
    Pro:'الباقة الموسعة (Pro)',
    Infinity:'الباقة العليا (Infinity)',
   };
   const billingTerms=[['MONTHLY','priceMinor','شهري'],['SEMI_ANNUAL','semiAnnualPriceMinor','٦ أشهر'],['ANNUAL','annualPriceMinor','سنوي'],['LIFETIME','lifetimePriceMinor','مدى الحياة']];
   const termLabel=term=>billingTerms.find(([code])=>code===term)?.[2]||'';
   function orderPrice(order){
    const chosen=billingTerms.find(([code])=>code===order?.term);
    const value=chosen&&order.packageSnapshot?.[chosen[1]];
    return value!=null&&chosen?`${money(value)} · ${chosen[2]} (قبل الضريبة)`:formatPackagePricing(order?.packageSnapshot);
   }
   function termChoicesMarkup(pkg,selected){
    if(!pkg||(pkg.semiAnnualPriceMinor==null&&pkg.lifetimePriceMinor==null))return '';
    const offered=billingTerms.filter(([,field])=>pkg[field]!=null);
    const checked=offered.some(([code])=>code===selected)?selected:offered[0]?.[0];
    return `<fieldset class="package-choice-list"><legend>مدة الاشتراك</legend>${offered.map(([code,field,label])=>`<label class="package-choice"><input type="radio" name="term" value="${code}" ${code===checked?'checked':''} required><span class="package-choice-content"><span class="package-choice-heading"><b>${label}</b><span style="color:#1b5e3a;font-weight:700">${money(pkg[field])}</span></span></span></label>`).join('')}<p class="text-muted">الأسعار قبل الضريبة. تبدأ المدة من يوم تفعيل الحساب.</p></fieldset>`;
   }
   function packageTitle(pkgOrCode){
    if(pkgOrCode&&typeof pkgOrCode==='object')return pkgOrCode.nameAr||packageArabicNames[pkgOrCode.code]||pkgOrCode.code;
    return packageArabicNames[pkgOrCode]||String(pkgOrCode||'');
   }
   function formatPackagePricing(pkg){
    if(!pkg||pkg.priceMinor==null)return 'حسب العرض';
    if(pkg.semiAnnualPriceMinor!=null||pkg.lifetimePriceMinor!=null)
     return [[pkg.priceMinor,'شهريًا'],[pkg.semiAnnualPriceMinor,'لستة أشهر'],[pkg.annualPriceMinor,'سنويًا'],[pkg.lifetimePriceMinor,'مدى الحياة']]
      .filter(([value])=>value!=null).map(([value,label])=>`${money(value)} ${label}`).join(' · ')+' (قبل الضريبة)';
    const monthly=money(pkg.priceMinor);
    const annual=pkg.annualPriceMinor!=null?money(pkg.annualPriceMinor):money(String(Number(pkg.priceMinor)*12));
    return `${monthly} شهريًا · ${annual} سنويًا (قبل الضريبة)`;
   }
   function bankTransferPanelMarkup(d){
    const o=d.order,bt=d.bankTransfer;
    const uploadedReceipt=(d.documents||[]).find(doc=>doc.key==='bank-transfer-receipt');
      if(bt?.pendingApproval)return '<div class="notice customer-payment-note" role="status"><b>بيانات الدفع غير متاحة بعد</b><p>تظهر بيانات التحويل وإرفاق الإيصال بعد اعتماد الطلب فقط.</p></div>';
     const canUpload=['APPROVED','ACTIVE'].includes(o.status);
    if(!bt||!bt.enabled)return customerPaymentNotice(o);
     return `<section class="panel" style="border:1.5px solid #2b6e49;background:#f4faf6"><div class="panel-head"><div><span class="eyebrow">الدفع المفعّل حاليًا · التحويل البنكي</span><h3>البيانات البنكية وإرفاق إيصال السداد</h3></div><span class="tag">${uploadedReceipt?'تم إرفاق الإيصال':'بانتظار إرفاق الإيصال'}</span></div><div class="panel-body stack"><p class="text-muted" style="margin:0">الوسيلة المفعّلة حاليًا هي <b>التحويل البنكي المباشر</b>. بعد التحويل، أرفق الإيصال للمراجعة المالية. رفع الإيصال وحده لا يثبت السداد.</p><div class="stack" style="background:#fff;border:1px solid #d5e5dc;border-radius:12px;padding:14px"><div class="row"><span class="text-muted">الباقة المختارة</span><b>${esc(packageTitle(o.packageSnapshot||o.packageCode))}</b></div><div class="row"><span class="text-muted">قيمة الباقة</span><b>${orderPrice(o)}</b></div><div class="row"><span class="text-muted">اسم البنك</span><b>${esc(bt.bankName)}</b></div><div class="row"><span class="text-muted">اسم صاحب الحساب</span><b>${esc(bt.accountHolder)}</b></div><div class="row"><span class="text-muted">رقم الآيبان (IBAN)</span><div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap"><b dir="ltr" style="font-family:monospace;letter-spacing:.03em">${esc(bt.iban)}</b><button type="button" class="btn outline small" id="copy-iban" data-iban="${esc(bt.iban)}">نسخ الآيبان</button></div></div></div>${uploadedReceipt?`<div class="notice" role="status"><b>تم إرفاق إيصال التحويل البنكي:</b> ${esc(uploadedReceipt.fileName)} · الحالة: ${esc(uploadedReceipt.status==='APPROVED'?'معتمد':uploadedReceipt.status==='REJECTED'?'مرفوض — يرجى إعادة الرفع':'قيد المراجعة المالية')} <button class="btn outline small" type="button" data-download="${esc(uploadedReceipt._id)}" style="margin-inline-start:8px">عرض الإيصال</button></div>`:''}${canUpload?`<form id="upload-bank-receipt" class="form-grid"><div class="field span2"><label for="bank-receipt-file">${uploadedReceipt?'استبدال إيصال التحويل البنكي (PDF أو PNG أو JPEG)':'إرفاق إيصال التحويل البنكي (PDF أو PNG أو JPEG)'}</label><input id="bank-receipt-file" class="input" type="file" name="receipt" accept="application/pdf,image/png,image/jpeg" required></div><div class="span2"><button class="btn primary" type="submit">${uploadedReceipt?'تحديث إيصال التحويل':'إرفاق إيصال التحويل البنكي'}</button></div></form>`:''}</div></section>`;
   }
   function customerPaymentNotice(order){
    if(['ACTIVE','DELIVERED'].includes(order.status)){
     return '<div class="notice customer-payment-note" role="note"><b>خيارات الدفع</b><p>الدفع بالبطاقة وTabby وTamara غير متاح حاليًا. راجع بوابة الاشتراك لأي مستحقات وتعليمات تحويل مفعّلة؛ رفع الإيصال لا يعني اعتماد السداد.</p></div>';
    }
    return '<div class="notice customer-payment-note" role="note"><b>الدفع في هذه الخطوة</b><p>التحويل البنكي غير مفعّل حاليًا في إعدادات المنصة.</p></div>';
   }
  function customerWorkflowAssistantMarkup(){
   return '<section class="panel customer-workflow-assistant" aria-labelledby="customer-assistant-heading"><div class="panel-head"><div><h2 id="customer-assistant-heading">مساعد الطلب</h2><span class="tag">إرشاد آمن</span></div></div><div class="panel-body"><p class="text-muted">يعرض خطوات محددة من بيانات حسابك والكتالوج المنشور فقط. لا يرسلها إلى نموذج خارجي ولا يختار باقة أو يرسل طلبًا نيابةً عنك.</p><form id="customer-assistant-form" class="customer-assistant-controls"><label class="field" for="customer-assistant-topic">ما الذي تريد معرفته؟</label><select id="customer-assistant-topic" class="select" name="topic"><option value="packages">مقارنة الباقات المنشورة</option><option value="profile">البيانات الناقصة في الملف</option><option value="documents">المستندات المطلوبة</option><option value="status">حالة الطلب والخطوة التالية</option></select><button class="btn outline" type="submit">عرض الإرشاد</button></form><div id="customer-assistant-answer" class="customer-assistant-answer" aria-live="polite" role="status"></div></div></section>';
  }
  function wireCustomerWorkflowAssistant(){
   const form=document.getElementById('customer-assistant-form');
   const answerBox=document.getElementById('customer-assistant-answer');
   if(!form||!answerBox)return;
   form.addEventListener('submit',async event=>{
    event.preventDefault();
    const button=form.querySelector('button[type="submit"]');
    const topic=form.elements.topic.value;
    button.disabled=true;
    answerBox.textContent='جارٍ إعداد الإرشاد من بيانات الحساب…';
    try{
     if(topic==='packages')catalog=await A.catalog();
     if(topic==='documents'){
      const orders=Array.isArray(meData?.orders)?meData.orders:[];
      const latest=orders.find(isOpenOrder)||orders[0];
      if(latest&&detail?.order?._id!==latest._id)detail=await A.order(latest._id);
     }
     const result=window.ThanarahCustomerWorkflowAssistant.answer(topic,{
      account:meData?.account,orders:meData?.orders,catalog,detail,
     });
     answerBox.innerHTML=`<strong>${esc(result.title)}</strong><ul>${result.lines.map(line=>`<li>${esc(line)}</li>`).join('')}</ul>${result.action?`<button class="btn outline small" type="button" data-assistant-action="${esc(result.action)}" ${result.orderId?`data-order-id="${esc(result.orderId)}"`:''} ${result.fieldKey?`data-field-key="${esc(result.fieldKey)}"`:''}>${esc(result.actionLabel||'متابعة')}</button>`:''}`;
    }catch(error){
     answerBox.textContent=error?.message||'تعذر إعداد الإرشاد من البيانات المتاحة. أعد المحاولة.';
    }finally{button.disabled=false}
   });
   answerBox.addEventListener('click',event=>{
    const button=event.target.closest('[data-assistant-action]');
    if(!button)return;
    if(button.dataset.assistantAction==='profile'){
     const panel=document.getElementById('profile-panel');
     if(panel)panel.open=true;
     const form=document.getElementById('profile-form');
     form?.scrollIntoView({behavior:'smooth',block:'center'});
     const fieldKey=button.dataset.fieldKey;
     if(fieldKey)Array.from(form?.querySelectorAll('[name]')||[])
      .find(field=>field.name===fieldKey)?.focus({preventScroll:true});
    }else if(button.dataset.assistantAction==='new-order')void newOrder();
    else if(button.dataset.assistantAction==='open-order'&&button.dataset.orderId)void openOrder(button.dataset.orderId);
   });
  }
  function portal(preloadedWorkspaces){let a=meData.account,orders=meData.orders||[];const profileFields=['legalName','displayName','registrationNumber','taxNumber','city','address','contactName','phoneE164'],profileCount=profileFields.filter(key=>String(a.profile?.[key]||'').trim()).length;app.innerHTML=`${appbar()}<main class="wrap app-main"><div class="page-title"><div><span class="eyebrow">مساحة العميل</span><h1>مرحبًا، ${esc(a.fullName)}</h1><p>تابع بيانات المنشأة والطلبات وسجل المراجعة من هنا.</p></div><button class="btn primary" id="new-order">طلب جديد</button></div>${customerDashboardMarkup(meData)}${customerClinicAccountsMarkup(meData)}<div class="grid-main"><div class="stack"><section class="panel"><div class="panel-head"><h2>طلباتك</h2><span class="tag">${orders.length} طلب</span></div><div class="panel-body"><div class="field customer-order-filter"><label for="order-filter">تصفية الطلبات</label><select id="order-filter" class="select"><option value="all">كل الطلبات</option><option value="action">تحتاج إلى إجراء</option><option value="review">قيد المراجعة</option><option value="active">عيادات مفعّلة أو مستلمة</option><option value="closed">مرفوضة أو ملغاة</option></select></div><div id="customer-orders-list">${customerOrderRows(orders)}</div></div></section><section id="order-view"></section></div><aside class="stack"><details class="panel customer-profile-panel" id="profile-panel"><summary class="panel-head"><div><h2>ملف المنشأة</h2><span class="text-muted">اكتمال الملف</span></div><span class="tag">${profileCount} / ${profileFields.length}</span></summary><div class="panel-body">${profileForm(a.profile)}</div></details><section class="panel"><div class="panel-head"><h2>حالة التحقق</h2></div><div class="panel-body"><span class="tag ${a.phoneVerification?.status==='VERIFIED'?'':'warn'}">${a.phoneVerification?.status==='VERIFIED'?'تم التحقق':'غير متحقق'}</span>${a.phoneVerification?.status==='VERIFIED'?'<p class="text-muted">تم التحقق من رقم الجوال الحالي.</p>':a.verifiedEmail!==a.email?emailCheckMarkup(null):`<p class="text-muted">سنرسل رمز تحقق إلى رقم ملف المنشأة. قبول الإرسال لا يؤكد وصول الرسالة.</p><label class="check"><input id="wa-consent" type="checkbox"><span>أوافق على إرسال رسالة WhatsApp واحدة إلى رقم الجوال المسجل لغرض التحقق.</span></label><button class="btn outline small" id="whatsapp" type="button" disabled>إرسال رمز التحقق</button>`}<div id="wa-msg" aria-live="polite"></div></div></section></aside></div></main>`;
    setupCustomerNavigation();
    configurePrimaryOrderButton(orders);
  const pageTitle=app.querySelector('.page-title');
    if(pageTitle)pageTitle.insertAdjacentHTML('afterend','<div id="customer-systems-mount"></div>'+customerJourneyMarkup()+customerWorkflowAssistantMarkup());
    window.ThanarahCustomerSystems?.mount(document.getElementById('customer-systems-mount'),preloadedWorkspaces);
    app.querySelector('.customer-clinic-accounts')?.addEventListener('click',event=>{const button=event.target.closest('[data-open-clinic-order]');if(button)void openOrder(button.dataset.openClinicOrder)});
  document.getElementById('customer-journey-next').onclick=()=>{
    const button=document.getElementById('customer-journey-next');
     if(button.dataset.journeyAction==='profile'){
       const profilePanel=document.getElementById('profile-panel');
       if(profilePanel)profilePanel.open=true;
      const form=document.getElementById('profile-form');
      if(form){
        form.scrollIntoView({block:'center'});
        const firstMissing=Array.from(form.querySelectorAll('[required]')).find(field=>!String(field.value||'').trim());
        (firstMissing||form.querySelector('input'))?.focus({preventScroll:true});
      }
    }else if(button.dataset.journeyAction==='new-order')void newOrder();
    else if(button.dataset.orderId)void openOrder(button.dataset.orderId);
  };
   document.getElementById('logout').onclick=async()=>{await A.logout();auth()};document.getElementById('profile-form').onsubmit=saveProfile;document.getElementById('new-order')?.addEventListener('click',()=>void newOrder());document.getElementById('open-current-order')?.addEventListener('click',event=>void openOrder(event.currentTarget.dataset.orderId));document.getElementById('renew-latest-order')?.addEventListener('click',event=>{const order=orders.find(item=>item._id===event.currentTarget.dataset.orderId);if(order)void newOrder(order.packageCode,order._id)});
  const orderList=document.getElementById('customer-orders-list');
  orderList.onclick=event=>{const button=event.target.closest('[data-open]');if(button)void openOrder(button.dataset.open)};
  document.getElementById('order-filter').onchange=event=>{orderList.innerHTML=customerOrderRows(orders,event.target.value)};
   wireEmailCheck(true);
   const waConsent=document.getElementById('wa-consent');
   if(waConsent)waConsent.onchange=()=>{document.getElementById('whatsapp').disabled=!waConsent.checked};
   document.getElementById('whatsapp')?.addEventListener('click',()=>void sendWhatsAppCode());
   wireCustomerWorkflowAssistant();
 const requested=new URLSearchParams(location.search).get('package');if(requested)newOrder(requested);
 }
  async function saveProfile(e){e.preventDefault();let f=e.currentTarget,b=f.querySelector('button'),profile=Object.fromEntries(new FormData(f));b.disabled=true;try{await operationCall('profile',id=>A.profile({operationId:id,version:meData.account.version,profile}));operation=null;toast('تم حفظ بيانات المنشأة.');await loadPortal()}catch(x){const msg=x.message||'تعذر حفظ البيانات.';f.querySelector('#profile-error').textContent=msg;if(!x.status||x.status>=500){f.querySelectorAll('input').forEach(i=>i.readOnly=true);b.textContent='إعادة المحاولة بالبيانات نفسها';f.querySelector('.retry-ref').textContent='مرجع العملية: '+(operation?.id||'')}else{f.querySelectorAll('input').forEach(i=>i.readOnly=false);b.textContent='حفظ بيانات المنشأة';f.querySelector('.retry-ref').textContent=''}toast(msg,true)}finally{b.disabled=false}}
  async function newOrder(code,parentOrderId){
   try{
    if(!catalog)catalog=await A.catalog();
    const panel=document.getElementById('order-view');if(!panel)return;
     const issue=catalogOrderIssue(catalog,Boolean(parentOrderId));
    if(issue){panel.innerHTML=`<section class="panel"><div class="panel-body"><span class="eyebrow">جاهزية الطلب</span><h2>لا يمكن بدء الطلب الآن</h2><p class="text-muted">${esc(issue)}</p><a class="btn outline" href="/welcome/#packages">عرض حالة الباقات</a></div></section>`;return}
     const pkgs=configuredPackages(catalog),defaultCode=pkgs[0]?.code,selectedCode=pkgs.some(item=>item.code===code)?code:defaultCode;
       panel.innerHTML=`<section class="panel customer-order-create"><div class="panel-head"><div><span class="eyebrow">${parentOrderId?'طلب تجديد':'طلب عيادة'}</span><h2>${parentOrderId?'بدء دورة تجديد':'اختر الباقة المناسبة لعيادتك'}</h2></div><button class="btn outline small" id="close-new" type="button">إغلاق</button></div><div class="panel-body"><p class="text-muted">${parentOrderId?'التجديد طلب مراجعة جديد، ولا يمدد تلقائيًا مدة مدفوعة.':'أنشئ مسودة الطلب وارفع المستندات ثم أرسلها؛ لن تصل إلى فريق المراجعة إلا بعد إرسالها. تظهر بيانات التحويل وإرفاق الإيصال بعد تجهيز العيادة واعتماد الطلب أو تفعيله.'}</p>${catalog.requestOnly?`<div class="notice customer-preliminary-note" role="note"><b>طلب أولي غير ملزم</b><p>${esc(catalog.termsText||'لا ينشئ الطلب الأولي عقدًا أو اشتراكًا أو التزامًا ماليًا عند الإرسال. قد يتم التفعيل بعد تعيين مسؤول وربط العيادة والاشتراك؛ ولا يُسجل أي تحويل مدفوعًا دون مراجعة مالية.')}</p></div>`:''}<form id="create-order"><fieldset class="package-choice-list"><legend>الباقات المتاحة</legend>${pkgs.map((pkg,index)=>`<label class="package-choice"><input type="radio" name="packageCode" value="${esc(pkg.code)}" ${pkg.code===selectedCode?'checked':''} required><span class="package-choice-content"><span class="package-choice-heading"><b>${esc(packageTitle(pkg))}</b><span style="color:#1b5e3a;font-weight:700">${formatPackagePricing(pkg)}</span></span>${pkg.description?`<span class="package-choice-description">${esc(pkg.description)}</span>`:''}${Array.isArray(pkg.features)&&pkg.features.length?`<span class="package-choice-features">${pkg.features.slice(0,4).map(feature=>`<span>${esc(feature)}</span>`).join('')}</span>`:''}</span></label>`).join('')}</fieldset><div id="term-choices">${termChoicesMarkup(pkgs.find(item=>item.code===selectedCode),activeOrder?._id===parentOrderId?activeOrder?.term:'MONTHLY')}</div><div class="actions"><button class="btn primary" type="submit">${catalog.requestOnly?'إنشاء مسودة الطلب الأولي':'إنشاء الطلب ومتابعة المراجعة'}</button></div></form></div></section>`;
    document.getElementById('close-new').onclick=()=>panel.innerHTML='';
    let pendingPackageCode=null,pendingTerm=null;
    document.getElementById('create-order').onchange=event=>{
     if(event.target.name!=='packageCode')return;
     document.getElementById('term-choices').innerHTML=termChoicesMarkup(pkgs.find(item=>item.code===event.target.value),'MONTHLY');
    };
    document.getElementById('create-order').onsubmit=async event=>{
     event.preventDefault();
     const form=event.currentTarget,button=form.querySelector('button[type=submit]'),packageCode=pendingPackageCode||new FormData(form).get('packageCode'),choices=[...form.querySelectorAll('[name=packageCode],[name=term]')],term=pendingTerm||new FormData(form).get('term');
     if(!packageCode)return;
     button.disabled=true;
     try{
      const order=await operationCall('create:'+(parentOrderId||'new')+':'+packageCode+':'+(term||''),id=>A.createOrder({operationId:id,packageCode,...(term?{term}:{}),...(parentOrderId?{parentOrderId}:{})}));
      operation=null;pendingPackageCode=null;pendingTerm=null;toast('تم إنشاء المسودة.');await loadPortal();await openOrder(order._id);
     }catch(error){
      const retrySamePayload=!error.status||error.status>=500;
      pendingPackageCode=retrySamePayload?packageCode:null;
      pendingTerm=retrySamePayload?term:null;
      choices.forEach(choice=>choice.disabled=retrySamePayload);
      button.textContent=!error.status||error.status>=500?'إعادة المحاولة بالبيانات نفسها':catalog.requestOnly?'إنشاء مسودة الطلب الأولي':'إنشاء مسودة الطلب';
      const errBox=form.querySelector('.order-create-error')||(()=>{const d=document.createElement('div');d.className='statusline order-create-error';d.setAttribute('role','alert');form.prepend(d);return d})();
      errBox.textContent=error.message||'تعذر إنشاء الطلب.';
      if(['CUSTOMER_PROFILE_REQUIRED','CUSTOMER_TAX_NUMBER_REQUIRED'].includes(error.code)){
       const profilePanel=document.getElementById('profile-panel');
       if(profilePanel){profilePanel.open=true;profilePanel.scrollIntoView({behavior:'smooth',block:'center'});}
      }
      toast(error.message||'تعذر إنشاء الطلب.',true);
     }finally{button.disabled=false}
    };
   }catch(error){toast(error.message||'تعذر تحميل الباقات.',true)}
  }
 async function openOrder(id){detailId=id;const area=document.getElementById('order-view');if(!area)return;area.innerHTML='<section class="panel loading"><span class="skeleton"></span></section>';area.scrollIntoView({behavior:'smooth',block:'start'});try{detail=await A.order(id);activeOrder=detail.order;area.innerHTML=renderDetail(detail);wireDetail()}catch(e){area.innerHTML=`<section class="panel error">تعذر تحميل تفاصيل الطلب. ${e?.message?`<span>${esc(e.message)}</span>`:''} <button class="btn outline small" id="retry-detail">إعادة المحاولة</button></section>`;document.getElementById('retry-detail').onclick=()=>openOrder(id)}}
  function orderProfileSummaryMarkup(o){
   const p=o.profile||{};
   const rows=[
    ['الاسم النظامي',p.legalName],
    ['اسم العرض',p.displayName],
    ['السجل التجاري',p.registrationNumber],
    ['الرقم الضريبي',p.taxNumber],
    ['المدينة',p.city],
    ['رقم التواصل',p.phoneE164],
   ].filter(([,v])=>String(v||'').trim());
   if(!rows.length)return '';
   return `<section class="panel"><div class="panel-body"><h3>ملخص مراجعة بيانات الطلب</h3><div class="stack">${rows.map(([k,v])=>`<div class="row"><span class="text-muted">${esc(k)}</span><b>${esc(v)}</b></div>`).join('')}</div></div></section>`;
  }
 function emailCheckMarkup(order){
  const account=meData?.account;
  if(!account?.email||account.verifiedEmail===account.email||(order&&!['DRAFT','CHANGES_REQUESTED','APPROVED','ACTIVE','DELIVERED'].includes(order.status)))return '';
  return `<section class="panel"><div class="panel-body stack"><h3>تأكيد البريد الإلكتروني</h3>
   <p>أكّد بريدك <bdi>${esc(account.email)}</bdi> ${order?'قبل رفع المرفقات أو إرسال الطلب.':'قبل طلب رمز واتساب.'}</p>
   <form id="email-check" class="stack"><div><button type="button" class="btn outline small" id="email-send">إرسال رمز التأكيد</button></div>
   <div class="field"><label for="email-code">رمز التأكيد المكوّن من 16 حرفًا ورقمًا</label><input class="input" id="email-code" autocomplete="one-time-code" dir="ltr" required maxlength="16" pattern="[0-9a-fA-F]{16}"></div>
   <div><button class="btn primary" type="submit">تأكيد البريد</button></div><p id="email-status" role="status"></p></form></div></section>`;
 }
 function wireEmailCheck(forWhatsApp=false){
  const form=document.getElementById('email-check');if(!form)return;
  document.querySelectorAll('#upload-doc button,#upload-bank-receipt button,#submit-order').forEach(b=>b.disabled=true);
  const status=document.getElementById('email-status');
  async function check(send){
   const buttons=form.querySelectorAll('button');buttons.forEach(b=>b.disabled=true);
   status.textContent=send?'جارٍ إرسال الرمز…':'جارٍ التحقق…';
   try{
    const result=send?await A.sendEmailCode():await A.verifyEmail(document.getElementById('email-code').value);
    if(!result.verified){status.textContent='تحقّق من بريدك. الرمز صالح لعشر دقائق ويمكن طلب رمز جديد بعد دقيقة.';return}
    if(forWhatsApp)await loadPortal();else{await loadMe();await openOrder(detailId)}toast('تم تأكيد البريد الإلكتروني.');
   }catch(error){status.textContent=error.message||'تعذر تأكيد البريد. أعد المحاولة.'}
   finally{buttons.forEach(b=>b.disabled=false)}
  }
  document.getElementById('email-send').onclick=()=>check(true);
  form.onsubmit=event=>{event.preventDefault();void check(false)};
 }
   function renderDetail(d){let o=d.order,editable=['DRAFT','CHANGES_REQUESTED'].includes(o.status),missingRequired=(o.requirements||[]).filter(r=>r.required&&!(d.documents||[]).some(doc=>doc.key===r.key));return `<section class="panel"><div class="panel-head"><div><h2>تفاصيل الطلب · ${esc(packageTitle(o.packageSnapshot||o.packageCode))}</h2><span class="text-muted">${o.preliminary?'طلب أولي للمراجعة':o.purpose==='RENEWAL'?'تجديد · دورة مراجعة جديدة':'طلب جديد'} · ${orderPrice(o)}</span></div><span class="tag">${labels[o.status]||esc(o.status)}</span></div><div class="panel-body stack">${orderProgressMarkup(o)}${finalTermsSectionMarkup(o)}${emailCheckMarkup(o)}${bankTransferPanelMarkup(d)}${orderProfileSummaryMarkup(o)}${o.reason?`<div class="statusline">${esc(o.reason)}</div>`:''}<div class="text-muted">مسؤول الحساب: ${esc(d.accountManager?.name||d.manager?.name||meData?.accountManager?.name||(o.managerId?'تم تعيين مسؤول حساب':'سيظهر عند التعيين'))}</div>${documentRequirementsMarkup(o,d.documents)}${['ACTIVE','DELIVERED'].includes(o.status)?deliveryView(d.delivery,o,d.subscription,d.website,d.domain):''}${editable?`<section><h3>المستندات المطلوبة</h3><p class="text-muted">PDF أو PNG أو JPEG، بحد أقصى 4 ميغابايت لكل ملف و20 ميغابايت للحساب. رفع بديل يحذف الملف السابق.</p><form id="upload-doc" class="form-grid"><div class="field"><label for="upload-key">نوع المستند</label><select id="upload-key" class="select" name="key" required>${(o.requirements||[]).map(r=>`<option value="${esc(r.key)}">${esc(r.label)}${r.required?' · مطلوب':''}</option>`).join('')}</select></div><div class="field"><label for="upload-receipt">الملف</label><input id="upload-receipt" class="input" type="file" name="receipt" accept="application/pdf,image/png,image/jpeg" required></div><div class="span2"><button class="btn outline">رفع المستند</button></div></form></section>`:''}<section><h3>المستندات</h3>${(d.documents||[]).map(doc=>`<div class="row"><div><b>${esc(doc.fileName)}</b><div class="text-muted">${esc(doc.key==='bank-transfer-receipt'?'إيصال التحويل البنكي':doc.key)} · ${esc(doc.status)}${doc.reason?' · '+esc(doc.reason):''}</div></div><button class="btn outline small" data-download="${esc(doc._id)}">تنزيل آمن</button></div>`).join('')||'<p class="text-muted">لم ترفع مستندات بعد.</p>'}</section>${o.status==='DRAFT'||o.status==='CHANGES_REQUESTED'?`<section class="panel"><div class="panel-body"><h3>شروط تقديم الطلب</h3><div class="legal">${esc(o.termsText||'لا توجد شروط محفوظة مع هذا الطلب.')}</div>${missingRequired.length?`<div class="statusline" role="alert" style="margin-top:12px">قبل الإرسال، ارفع المستندات المطلوبة التالية: ${esc(missingRequired.map(r=>r.label||r.key).join('، '))}.</div>`:''}<div id="order-submit-status" role="alert" aria-live="polite" style="margin-top:10px"></div><label class="check" style="margin-top:12px"><input type="checkbox" id="terms-check"><span>قرأت الشروط المحفوظة مع هذا الطلب وأوافق عليها عند إرساله.</span></label><div class="actions" style="margin-top:12px;display:flex;flex-wrap:wrap;gap:10px"><button class="btn primary" id="submit-order" type="button" ${!o.termsText?'disabled':''}>إرسال الطلب للمراجعة</button><button class="btn danger small" id="cancel-order" type="button">إلغاء المسودة</button></div></div></section>`:''}
 ${['ACTIVE','DELIVERED'].includes(o.status)?`<section class="panel"><div class="panel-body"><h3>اشتراك العيادة</h3><button class="btn outline small" id="subscription">فتح بوابة الاشتراك</button><div id="sub-data"></div></div></section>`:''}
 ${(d.invoices||[]).length?`<section class="panel"><div class="panel-body"><h3>الفواتير</h3>${d.invoices.map(i=>`<div class="row"><span>فاتورة ${esc(i.number||'مسودة غير صادرة')} · ${esc(({DRAFT:'مسودة غير صادرة',ISSUED:'صادرة',PAID:'مسددة بتحويل معتمد',VOID:'ملغاة'})[i.status]||i.status)} · ${money(i.totalMinor)}</span></div>`).join('')}</div></section>`:''}
 ${o.status==='ACTIVE'?`<section class="panel"><div class="panel-body"><h3>استلام حساب العيادة</h3><p>تم ربط الاشتراك بعد تحقق الفريق من الإعداد. لم يكتمل التسليم حتى الآن.</p>${d.delivery?.available?'<button class="btn primary" id="acknowledge">أؤكد استلام حساب العيادة</button>':'<p class="notice">الحساب غير متاح للاستلام الآن؛ راجع مدير الحساب.</p>'}</div></section>`:''}${o.status==='DELIVERED'?`<section class="panel"><div class="panel-body"><h3>تم تسجيل استلام العيادة</h3>${d.review?'<p class="text-muted">شكرًا لملاحظاتك. تم تسجيل رأيك لهذا الطلب.</p>':`<form id="review-form" class="form-grid" style="margin-top:15px"><div class="field"><label for="feedback-rating">تقييم تجربتك</label><select id="feedback-rating" class="select" name="rating"><option value="5">5</option><option value="4">4</option><option value="3">3</option><option value="2">2</option><option value="1">1</option></select></div><div class="field"><label for="feedback-comment">ملاحظتك (اختياري)</label><input id="feedback-comment" class="input" name="comment"></div><div class="span2"><button class="btn outline">إرسال ملاحظة خاصة</button></div></form>`}</div></section>`:''}
 <section><h3>سجل الإجراءات</h3>${(d.events||[]).slice().reverse().map(ev=>`<div class="event"><time>${new Date(ev.at).toLocaleString('ar-SA')}</time><span>${esc(eventLabel(ev.action))}${ev.reason?' · '+esc(ev.reason):''}</span></div>`).join('')||'<p class="text-muted">لا توجد إجراءات مسجلة بعد.</p>'}</section>
 ${!o.open&&o.status==='DELIVERED'?`<div><button class="btn outline small" id="renew">بدء طلب تجديد</button><span class="text-muted">التجديد دورة مراجعة جديدة وليس تمديدًا تلقائيًا للمدة المدفوعة.</span></div>`:''}</div></div></section>`}
 function wireDetail(){wireEmailCheck();document.querySelectorAll('[data-download]').forEach(b=>b.onclick=async()=>{b.disabled=true;try{await A.downloadDocument(b.dataset.download)}catch(e){toast(e.message||'تعذر تنزيل المستند.',true)}finally{b.disabled=false}});
  document.getElementById('copy-iban')?.addEventListener('click',async ev=>{const iban=ev.currentTarget.dataset.iban||'';try{await navigator.clipboard.writeText(iban);toast('تم نسخ رقم الآيبان.')}catch{toast('الآيبان: '+iban)}});
  let bankReceiptForm=document.getElementById('upload-bank-receipt');if(bankReceiptForm)bankReceiptForm.onsubmit=async e=>{e.preventDefault();let b=bankReceiptForm.querySelector('button'),file=bankReceiptForm.receipt.files[0],key='upload:'+detailId+':bank-transfer-receipt';if(!file){toast('اختر ملف إيصال التحويل أولًا.',true);return}if(file.size>4194304){toast('حجم الملف يتجاوز 4 ميغابايت.',true);return}if(!['application/pdf','image/png','image/jpeg'].includes(file.type)){toast('الملفات المقبولة PDF أو PNG أو JPEG.',true);return}let fd=new FormData();fd.append('receipt',file);fd.append('key','bank-transfer-receipt');fd.append('version',String(activeOrder.version));let id=op();fd.append('operationId',id);b.disabled=true;try{await A.upload(detailId,fd);toast('تم إرفاق إيصال التحويل البنكي بنجاح وسيتم مراجعته فورًا.');await openOrder(detailId)}catch(x){toast(x.message||'تعذر رفع إيصال التحويل.',true)}finally{b.disabled=false}};
  let upload=document.getElementById('upload-doc');if(upload)upload.onsubmit=async e=>{e.preventDefault();let b=upload.querySelector('button'),file=upload.receipt.files[0],key='upload:'+detailId+':'+upload.key.value;if(operation&&operation.key!==key){toast('هناك عملية سابقة غير مؤكدة. أعد المحاولة بالبيانات نفسها أولًا.',true);return}if(file&&file.size>4194304){toast('حجم الملف يتجاوز 4 ميغابايت.',true);return}if(file&&!['application/pdf','image/png','image/jpeg'].includes(file.type)){toast('الملفات المقبولة PDF أو PNG أو JPEG.',true);return}let fd=new FormData();fd.append('receipt',file);fd.append('key',upload.key.value);fd.append('version',String(activeOrder.version));let id=operation?.id||op();operation={key,id};fd.append('operationId',id);b.disabled=true;try{await A.upload(detailId,fd);operation=null;toast('تم رفع المستند.');await openOrder(detailId)}catch(x){if(x.status&&x.status<500){operation=null;upload.querySelectorAll('input,select').forEach(el=>el.disabled=false);b.textContent='رفع المستند'}else{upload.querySelectorAll('input,select').forEach(el=>el.disabled=true);b.textContent='إعادة المحاولة بالبيانات نفسها'}toast(x.message||'تعذر رفع المستند.',true)}finally{b.disabled=false}};
  const act=async(action,extra={},triggerBtn=null)=>{let b=triggerBtn||document.activeElement;const statusBox=document.getElementById('order-submit-status');if(statusBox)statusBox.innerHTML='';if(b&&b.tagName==='BUTTON')b.disabled=true;try{await operationCall(`action:${detailId}:${action}`,id=>A.customerAction(detailId,{operationId:id,version:activeOrder.version,action,...extra}));operation=null;toast('تم تحديث الطلب.');await openOrder(detailId);await loadMe()}catch(e){if(b&&b.tagName==='BUTTON')b.textContent=!e.status||e.status>=500?'إعادة المحاولة بالبيانات نفسها':action==='submit'?'إرسال الطلب للمراجعة':action==='acknowledge'?'أؤكد استلام حساب العيادة':'إلغاء المسودة';if(statusBox)statusBox.innerHTML=`<div class="statusline">${esc(e.message||'تعذر تحديث الطلب.')}</div>`;toast(e.message||'تعذر تحديث الطلب.',true)}finally{if(b&&b.tagName==='BUTTON')b.disabled=false}};
  document.getElementById('submit-order')?.addEventListener('click',ev=>{const statusBox=document.getElementById('order-submit-status');if(!document.getElementById('terms-check').checked){const msg='يجب وضع علامة الموافقة على شروط تقديم الطلب قبل الإرسال.';if(statusBox)statusBox.innerHTML=`<div class="statusline">${msg}</div>`;toast(msg,true);return}act('submit',{acceptedTermsVersion:activeOrder.termsVersion},ev.currentTarget)});document.getElementById('cancel-order')?.addEventListener('click',ev=>{if(confirm('هل تريد إلغاء هذه المسودة وحذف مرفقاتها؟'))act('cancel',{},ev.currentTarget)});document.getElementById('acknowledge')?.addEventListener('click',ev=>act('acknowledge',{},ev.currentTarget));
 document.getElementById('renew')?.addEventListener('click',()=>newOrder(activeOrder.packageCode,activeOrder._id));
 document.getElementById('subscription')?.addEventListener('click',async e=>{const trigger=e.currentTarget;trigger.disabled=true;try{let data=await A.subscription(activeOrder._id),box=document.getElementById('sub-data');box.innerHTML=`<div class="statusline">بيانات الاشتراك الحالية من بوابة الاشتراك المعتمدة.</div>${objectView(data.subscription,'الاشتراك')}${Array.isArray(data.transfers)?`<h4>التحويلات</h4>${data.transfers.map(t=>objectView(t,'تحويل')).join('')}`:''}${data.bankTransfer?.enabled?`${objectView(data.bankTransfer,'تعليمات التحويل البنكي')}<form id="transfer" style="margin-top:14px"><div class="field"><label for="transfer-receipt">إرفاق مستند تحويل</label><input id="transfer-receipt" class="input" type="file" name="receipt" accept="application/pdf,image/png,image/jpeg" required></div><p class="text-muted">رفع مستند لا يعني اعتماد التحويل أو تسجيل السداد.</p><button class="btn outline">إرسال مستند التحويل</button></form>`:'<p class="notice">التحويل البنكي غير مفعّل حاليًا. لم تُجرَ عملية دفع.</p>'}`;const transferForm=document.getElementById('transfer');if(transferForm)transferForm.onsubmit=async ev=>{ev.preventDefault();let form=ev.currentTarget,fd=new FormData();fd.append('receipt',form.receipt.files[0]);let b=form.querySelector('button');b.disabled=true;try{await operationCall('transfer:'+activeOrder._id,id=>A.uploadTransfer(activeOrder._id,fd,id));operation=null;toast('تم إرسال المستند للمراجعة.')}catch(x){if(!x.status||x.status>=500){form.receipt.disabled=true;b.textContent='إعادة المحاولة بالبيانات نفسها'}else{form.receipt.disabled=false;b.textContent='إرسال مستند التحويل'}toast(x.message||'تعذر إرسال التحويل.',true)}finally{b.disabled=false}}}catch(x){toast(x.message||'تعذر فتح بوابة الاشتراك.',true)}finally{trigger.disabled=false}});
  let rf=document.getElementById('review-form');if(rf)rf.onsubmit=async e=>{e.preventDefault();let v=Object.fromEntries(new FormData(rf)),b=rf.querySelector('button');b.disabled=true;try{await operationCall('review:'+activeOrder._id,id=>A.review(activeOrder._id,{operationId:id,rating:Number(v.rating),comment:v.comment}));operation=null;toast('تم حفظ ملاحظتك الخاصة.');await openOrder(detailId)}catch(x){if(!x.status||x.status>=500){rf.querySelectorAll('input,select').forEach(el=>{el.readOnly=true;el.style.pointerEvents='none';el.tabIndex=-1});b.textContent='إعادة المحاولة بالبيانات نفسها'}else{rf.querySelectorAll('input,select').forEach(el=>{el.readOnly=false;el.style.pointerEvents='';el.tabIndex=0});b.textContent='إرسال ملاحظة خاصة'}toast(x.message||'تعذر إرسال الملاحظة.',true)}finally{b.disabled=false}}
 }
 function objectView(value,title){if(value==null)return'';if(typeof value!=='object')return`<div class="row"><b>${esc(title)}</b><span>${esc(value)}</span></div>`;if(Array.isArray(value))return value.length?`<section><h4>${esc(title)}</h4>${value.map((v,i)=>objectView(v,`${title} ${i+1}`)).join('')}</section>`:`<p class="text-muted">${esc(title)}: لا توجد سجلات.</p>`;return`<section class="panel" style="margin:10px 0"><div class="panel-head"><h4>${esc(title)}</h4></div><div class="panel-body">${Object.entries(value).filter(([k,v])=>!/(token|secret|password)/i.test(k)&&v!=null&&typeof v!=='object').map(([k,v])=>`<div class="row"><span class="text-muted">${esc(k)}</span><b>${esc(v)}</b></div>`).join('')}${Object.entries(value).filter(([k,v])=>!/(token|secret|password)/i.test(k)&&v&&typeof v==='object').map(([k,v])=>objectView(v,k)).join('')}</div></section>`}
 function deliveryView(delivery,order={},subscription=null,website=null,domain=null){
  if(!delivery)return'';
  if(delivery.available&&delivery.url){
   let href='';
   try{const u=new URL(delivery.url,location.origin);if(u.protocol==='https:'||u.origin===location.origin)href=u.href}catch{}
   if(!href)return'<div class="statusline">رابط التسليم الوارد غير صالح للفتح من هذه الصفحة. تواصل مع مسؤول الحساب.</div>';
   const date=value=>value?esc(new Date(value).toLocaleDateString('ar-SA')):'غير محدد';
   const status=subscription?.status==='ACTIVE'?'نشط':subscription?.status==='SUSPENDED'?'موقوف مؤقتًا':subscription?.status||'غير متاح';
   const duration=subscription?.startsAt&&subscription?.endsAt?Math.max(0,Math.ceil((new Date(subscription.endsAt)-new Date(subscription.startsAt))/86400000))+' يوم':order.term==='LIFETIME'?'مدى الحياة':'غير محددة';
   const domainLabels={
    PENDING_DNS:'بانتظار إثبات ملكية النطاق',
    OWNERSHIP_VERIFIED:'ملكية النطاق مثبتة؛ جاهزية النشر غير مؤكدة',
    RENDER_NOT_CONFIGURED:'ملكية النطاق مثبتة؛ ربط Render غير مهيأ',
    RENDER_DNS_PENDING:'Render مربوط؛ بانتظار توجيه DNS',
    RENDER_VERIFIED:'Render أكد DNS وأصدر شهادة HTTPS',
    RENDER_ERROR:'تعذر إكمال الربط مع Render',
   };
   const domainStatus=domainLabels[domain?.status]||'لا يوجد نطاق خاص مربوط';
   const domainNote=domain?.status==='RENDER_VERIFIED'
    ?'أكد Render إعداد DNS ويتولى إصدار شهادة HTTPS وتجديدها.'
    :domain?.status==='RENDER_DNS_PENDING'
     ?`أضف سجل CNAME إلى ${domain.dnsTarget||'هدف الخدمة المعروض لمسؤول العيادة'} لدى مزود DNS. النطاق الجذري قد يحتاج سجلًا مختلفًا من Render.`
     :domain?.status==='RENDER_NOT_CONFIGURED'
      ?'أُثبتت الملكية في ثنارة، لكن ربط Render غير مهيأ على خدمة الإنتاج.'
      :domain?.status==='RENDER_ERROR'
       ?'راجع إعداد Render أو حدوده ثم أعد المحاولة من إعدادات العيادة.'
       :'إثبات TXT وحده لا يثبت أن النطاق أصبح مباشرًا عبر HTTPS.';
   const publicSite=website?.status==='PUBLISHED'&&website.publicPath?`<a class="btn outline" href="${esc(website.publicPath)}" target="_blank" rel="noopener noreferrer">الموقع المنشور</a>`:'';
   return `<section class="notice customer-delivery-welcome"><span class="eyebrow">مرحبًا بك في ثنارة</span><h3>حساب عيادتك جاهز</h3><p>تم تفعيل الوصول وإغلاق الطلب تلقائيًا بعد التأكد من جاهزية الحساب.</p><div class="customer-delivery-summary"><div><small>الباقة</small><strong>${esc(order.packageSnapshot?.nameAr||packageTitle(order.packageSnapshot||order.packageCode||''))}</strong></div><div><small>حالة الاشتراك</small><strong>${esc(status)}</strong></div><div><small>بداية الاشتراك</small><strong>${date(subscription?.startsAt)}</strong></div><div><small>نهاية الاشتراك</small><strong>${date(subscription?.endsAt)}</strong></div><div><small>مدة الاشتراك من التواريخ المسجلة</small><strong>${esc(duration)}</strong></div><div><small>حالة النطاق الخاص</small><strong>${esc(domainStatus)}</strong>${domain?.hostname?`<small dir="ltr">${esc(domain.hostname)}</small>`:''}${domain?.dnsTarget?`<small dir="ltr">CNAME → ${esc(domain.dnsTarget)}</small>`:''}</div></div><p class="text-muted">${esc(domainNote)}</p><h4>ابدأ الآن</h4><div class="customer-delivery-links"><a class="btn primary" href="${esc(href)}" target="_blank" rel="noopener noreferrer">فتح مساحة العيادة</a><a class="btn outline" href="/appointments/">لوحة العيادة</a><a class="btn outline" href="/website-builder/">محرر موقع العيادة</a>${publicSite}</div><p class="text-muted">استخدم حسابك الحالي، ولا تشارك كلمة المرور عبر البريد أو واتساب.</p></section>`;
  }
  return'<div class="statusline">رابط حساب العيادة غير متاح حاليًا. لن نعرض التسليم على أنه مكتمل قبل توفره.</div>';
 }
  async function loadMe(){meData=await A.me()}
 async function loadPortalData(){await loadMe()}
 async function loadPortal(){const workspacesPromise=window.CompanyApi?.request('/session/tenants').then(response=>({response}),error=>({error}))||null;await loadPortalData();portal(workspacesPromise);app.querySelector('main.wrap.app-main')?.classList.add('customer-workspace')}
  function sessionRestoreError(error){app.innerHTML=`<main class="auth"><section class="auth-main"><div class="auth-form"><span class="eyebrow">مساحة العميل</span><h2>تعذر التحقق من الجلسة</h2><p class="text-muted">تعذر الاتصال بخدمة الجلسات مؤقتًا. لم يتم إنهاء الجلسة؛ أعد المحاولة.</p>${error?.message?`<div class="statusline" role="alert">${esc(error.message)}</div>`:''}<button class="btn primary" id="retry-session" type="button">إعادة المحاولة</button><p><a class="text-muted" href="/welcome/">العودة للخدمات</a></p></div></section></main>`;document.getElementById('retry-session')?.addEventListener('click',()=>void init())}
  function handlePortalError(error){if(!error?.status||error.status>=500)sessionRestoreError(error);else auth('login',error.message||'انتهت الجلسة. سجّل الدخول مجددًا.')}
  async function init(){let restored=false;try{restored=await A.restoreSession()}catch(error){sessionRestoreError(error);return}if(!restored){auth(new URLSearchParams(location.search).get('mode')==='register'?'register':'login');return}try{await loadPortal()}catch(error){handlePortalError(error)}}
 init();
})();
