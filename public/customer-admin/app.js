(function(){
 'use strict';
 window.addEventListener('thanarah:authenticated',event=>{if(event.detail.audience==='staff')void init()});
 const app=document.getElementById('app'),A=window.JourneyApi;
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  let packageCodes=['Main'];
  const termNames={MONTHLY:'شهري',SEMI_ANNUAL:'٦ أشهر',ANNUAL:'سنوي',LIFETIME:'مدى الحياة'};
  const termFields={MONTHLY:'priceMinor',SEMI_ANNUAL:'semiAnnualPriceMinor',ANNUAL:'annualPriceMinor',LIFETIME:'lifetimePriceMinor'};
  const termSuffix=order=>order?.term?' · '+termNames[order.term]:'';
  const termPrice=order=>order?.term?order.packageSnapshot?.[termFields[order.term]]??'':'';
  const extraPrices=[['semiAnnualPriceMinor','سعر ٦ أشهر'],['annualPriceMinor','السعر السنوي'],['lifetimePriceMinor','سعر مدى الحياة']];
  function normalizePackages(packages){
   const main=(Array.isArray(packages)?packages:[]).find(item=>item.code==='Main');
   return [{...(main||{code:'Main',description:'',features:[],planId:null,priceMinor:'49900',semiAnnualPriceMinor:'229900',annualPriceMinor:'409900',lifetimePriceMinor:'10099900',published:true})}];
  }
  const op=()=>crypto.randomUUID(),labels=Object.freeze(Object.fromEntries(['DRAFT','SUBMITTED','CHANGES_REQUESTED','REJECTED','APPROVED','ACTIVE','DELIVERED','CANCELLED'].map(status=>[status,window.JourneyFormat.orderStatus(status)])));
  const money=window.JourneyFormat.money,invoiceStatus=window.JourneyFormat.invoiceStatus,documentStatus=window.JourneyFormat.documentStatus,eventLabel=window.JourneyFormat.eventAction;
 let session=null,catalogRecord=null,orders=[],inquiries=[],selectedInquiry=null,currentPage=1,eventPage=1,selected=null,detail=null,tab='orders',operation=null,orderStatusFilter='',queueFilter='all',inquiryStatusFilter='ALL',uiInitialized=false;
 const toast=(m,bad=false)=>{let n=document.createElement('div');n.className='toast'+(bad?' bad':'');n.setAttribute('role',bad?'alert':'status');n.setAttribute('aria-live',bad?'assertive':'polite');n.textContent=bad&&operation&&!m.includes(operation.id)?`${m} مرجع إعادة المحاولة: ${operation.id}`:m;document.body.append(n);setTimeout(()=>n.remove(),6500)};
 function call(key,fn){if(operation&&operation.key!==key)throw Object.assign(new Error('هناك عملية سابقة غير مؤكدة. أعد المحاولة بالبيانات نفسها أولًا.'),{status:503});if(!operation)operation={key,id:op()};const operationId=operation.id;return fn(operationId).then(result=>{if(operation?.id===operationId)operation=null;return result}).catch(e=>{if(e.status&&e.status<500)operation=null;throw e})}
 const has=p=>session.permissions?.includes(p);
 function loginError(e){app.innerHTML=`<main class="auth"><aside class="auth-side"><a href="/welcome/" class="brand" style="color:inherit"><img src="/assets/logo-mark.svg"><span>ثنارة<small style="color:#bdd1c5">مكتب خدمة العيادات</small></span></a><div><span class="eyebrow" style="color:#c5d89b">مراجعة مسؤولة</span><h1>مسار العميل واضح لفريقه أيضًا.</h1><p>تسجيل دخول الموظفين المصرح لهم فقط. لا تملك هذه الواجهة تجاوز قواعد التهيئة أو التحقق.</p></div><a href="/welcome/" class="text-muted">العودة إلى صفحة الخدمات</a></aside><section class="auth-main"><form class="auth-form" id="staff-login"><h2>دخول الموظفين</h2><p class="text-muted">نستخدم هوية المنصة القائمة وصلاحياتها.</p><div class="statusline" id="staff-login-error" role="alert">${esc(e||'سجّل الدخول بحساب موظف مخوّل.')}</div><div class="field"><label for="staff-email">البريد الإلكتروني</label><input id="staff-email" class="input" name="email" type="email" autocomplete="username" required></div><div class="field"><label for="staff-password">كلمة المرور</label><input id="staff-password" class="input" name="password" type="password" autocomplete="current-password" required></div><button class="btn primary" type="submit">دخول آمن</button><a class="btn outline" style="margin-top:9px;width:100%" href="/company/">فتح بوابة الشركة</a><button type="button" class="btn outline" style="margin-top:9px;width:100%" id="retry">إعادة التحقق من الجلسة</button></form></section></main>`;document.getElementById('retry').onclick=init;document.getElementById('staff-login').onsubmit=async ev=>{ev.preventDefault();let f=ev.currentTarget,b=f.querySelector('button[type=submit]'),v=Object.fromEntries(new FormData(f));b.disabled=true;try{if(!await A.login(v.email,v.password))throw Error('تعذر تسجيل الدخول.');session=await A.adminSession();if(!canOrderRead()&&!has('customers.catalog')&&!has('finance.read'))throw Error('لا تتضمن الجلسة صلاحيات خدمة العملاء.');layout();loadTab()}catch(x){f.querySelector('#staff-login-error').textContent=x.message||'تعذر تسجيل الدخول.';if(!x.status||x.status>=500){f.querySelectorAll('input').forEach(i=>i.readOnly=true);b.textContent='إعادة المحاولة بالبيانات نفسها'}else{f.querySelectorAll('input').forEach(i=>i.readOnly=false);b.textContent='دخول آمن'}}finally{b.disabled=false}}}
 function layout(){
   if(!uiInitialized){queueFilter=session.isRoot||has('customers.manage_all')?'all':has('customers.review')?'unassigned':'all';uiInitialized=true}
   if(!canOrderRead()&&(tab==='orders'||tab==='events'))tab=initialTab();
   if(!canInquiryRead()&&tab==='inquiries')tab=initialTab();
   const pageTitles={
    orders:['صندوق الاستقبال','طلبات العيادات المرسلة التي يحق لفريقك مراجعتها.'],
    catalog:['كتالوج الخدمات','إعداد الباقات والشروط التي تظهر للعملاء بعد النشر.'],
    finance:['الفواتير','إدارة الفواتير المرتبطة بالطلبات ضمن صلاحياتك.'],
     events:['سجل الطلبات','تتبع الإجراءات المسجلة على طلبات العملاء.'],
     inquiries:['استفسارات العملاء','استقبل استفسارات الموقع، استلمها أو وزّعها، وتابع حالتها من هنا.']
   },pageTitle=pageTitles[tab]||pageTitles.orders;
   const seesUnassigned=canOrderRead()&&has('customers.review');
    app.innerHTML=`<header class="appbar"><div class="wrap appbar-inner"><a href="/welcome/" class="brand"><img src="/assets/logo-mark.svg"><span>ثنارة<small>مكتب خدمة العيادات</small></span></a><div class="text-muted">${esc(session.employee?.name||'موظف مخوّل')} <button class="btn outline small" id="logout">خروج</button></div></div></header><main class="service-workspace-layout"><aside class="service-sidebar"><span class="eyebrow">مكتب خدمة العيادات</span><h2>مساحات العمل</h2><nav class="tabs service-nav" aria-label="التنقل في مكتب الخدمة">${canOrderRead()?`<button class="tab ${tab==='orders'?'active':''}" data-tab="orders"><span aria-hidden="true">▤</span>صندوق الطلبات</button>`:''}${canInquiryRead()?`<button class="tab ${tab==='inquiries'?'active':''}" data-tab="inquiries"><span aria-hidden="true">✉</span>استفسارات العملاء</button>`:''}${has('customers.catalog')?`<button class="tab ${tab==='catalog'?'active':''}" data-tab="catalog"><span aria-hidden="true">◇</span>كتالوج الخدمات</button>`:''}${!session.isRoot&&(has('finance.read')||has('finance.manage')||has('finance.post'))?`<button class="tab ${tab==='finance'?'active':''}" data-tab="finance"><span aria-hidden="true">◷</span>الفواتير</button>`:''}${canOrderRead()?`<button class="tab ${tab==='events'?'active':''}" data-tab="events"><span aria-hidden="true">≡</span>سجل الطلبات</button>`:''}</nav><div class="service-sidebar-note"><strong>${seesUnassigned?'طلبات جديدة غير معيّنة':'صلاحيات محددة'}</strong><p>${seesUnassigned?'يستلمها فريق المراجعة المخوّل. لا تظهر المسودات قبل أن يرسل العميل طلبه.':'تظهر الصفحات والإجراءات حسب الصلاحيات الممنوحة للحساب.'}</p></div></aside><section class="service-content"><div class="page-title service-page-title"><div><span class="eyebrow">مراجعة وتسليم</span><h1>${pageTitle[0]}</h1><p>${pageTitle[1]}</p></div></div><div id="workspace"></div></section></main>`;
 if(session.isRoot){const nav=app.querySelector('.service-nav');if(nav&&has('finance.read')&&!nav.querySelector('[data-tab="finance"]'))nav.insertAdjacentHTML('beforeend','<button class="tab" data-tab="finance"><span aria-hidden="true">◷</span>الفواتير</button>');const userBox=app.querySelector('.appbar-inner > div');if(userBox)userBox.insertAdjacentHTML('afterbegin','<a class="btn outline small" href="/platform-setup/">إدارة المنصة</a> ')}
 document.getElementById('logout').onclick=async()=>{await A.logout();loginError('انتهت الجلسة.')};document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{tab=b.dataset.tab;layout();loadTab()})}
  function canOrderRead(){return Boolean(session?.isRoot||(has('customers.read')||has('customers.manage')||has('customers.manage_all')||has('customers.review')||has('customers.activate')))}
   function canInquiryRead(){return Boolean(session?.isRoot||(has('customers.read')||has('customers.manage')||has('customers.manage_all')||has('customers.review')))}
 function initialTab(){return canOrderRead()?'orders':has('customers.catalog')?'catalog':has('finance.read')||has('finance.manage')||has('finance.post')?'finance':'events'}
 async function init(){try{if(!await A.restoreSession()){loginError();return}session=await A.adminSession();if(!canOrderRead()&&!has('customers.catalog')&&!has('finance.read')&&!has('finance.manage')&&!has('finance.post')){loginError('لا تتضمن الجلسة صلاحيات لمكتب العيادات.');return}tab=initialTab();layout();loadTab()}catch(e){loginError(e.message||'تعذر التحقق من صلاحيات الجلسة.')}}
  async function loadTab(){if(tab==='catalog')return loadCatalog();if(tab==='orders')return loadOrders();if(tab==='inquiries')return loadInquiries();if(tab==='finance')return loadFinance();return loadEvents()}
 function orderListOptions(page=currentPage){return{page,...(queueFilter==='unassigned'?{unassigned:true}:{}),...(orderStatusFilter?{status:orderStatusFilter}:{})}}
  function orderCard(o){
   const clinic=o.profile?.displayName||o.profile?.legalName||'—';
   const purpose=o.purpose==='RENEWAL'?'تجديد':'طلب جديد';
   const updated=new Date(o.updatedAt||o.createdAt).toLocaleDateString('ar-SA');
   return `<article class="queue-order-card ${selected===o._id?'is-selected':''}">
    <div class="queue-order-card-head"><div><strong>${esc(clinic)}</strong><span class="queue-order-city">${esc(o.profile?.city||'')}</span></div><span class="tag">${esc(labels[o.status]||o.status)}</span></div>
    <div class="queue-order-card-meta"><span>${purpose} · <bdi dir="ltr">${esc(o.packageCode)}</bdi>${termSuffix(o)}${o.preliminary?'<small class="queue-preliminary">طلب أولي · بلا التزام مالي</small>':''}</span><span class="queue-order-state ${o.managerId?'':'unassigned'}">${o.managerId?'مُسند':'غير معيّن'}</span><time>آخر تحديث ${esc(updated)}</time></div>
    <button class="btn outline small queue-open-order" type="button" data-id="${esc(o._id)}" aria-label="فتح طلب ${esc(clinic)}">فتح تفاصيل الطلب</button>
   </article>`;
  }
  async function loadOrders(){
   const w=document.getElementById('workspace');
   w.innerHTML='<section class="panel loading"><span class="skeleton"></span></section>';
   try{
     const res=await A.adminOrders(orderListOptions());orders=(res.items||[]).slice().sort((left,right)=>orderPriority(left)-orderPriority(right)||(Date.parse(right.updatedAt||'')||0)-(Date.parse(left.updatedAt||'')||0));
    const totalPages=Math.max(1,Math.ceil((res.total||0)/30));
    const cards=orders.map(orderCard).join('')||'<div class="empty queue-empty">لا توجد طلبات في هذا النطاق.</div>';
     w.innerHTML=`<section class="queue-intro"><div><h2>${queueFilter==='unassigned'?'طلبات جديدة غير معيّنة':'طلبات العيادات'}</h2><p>${queueFilter==='unassigned'?'طلبات أرسلها العملاء ولم تُسند بعد. يستلمها فريق خدمة العملاء المخوّل.':'ترتيب إرشادي داخل الصفحة الحالية: الطلبات المرسلة غير المعيّنة، ثم الاستكمالات، ثم بقية الحالات. يظل قرار المراجعة للموظف.'}</p></div><strong class="queue-total">${res.total||0} طلب</strong></section><div class="grid-main"><section class="panel"><div class="panel-head"><h2>صندوق الاستقبال</h2><span class="tag">${res.total||0} نتيجة</span></div><div class="panel-body"><div class="queue-filters"><div class="field"><label for="queue-filter">صندوق الطلبات</label><select id="queue-filter" class="select"><option value="all" ${queueFilter==='all'?'selected':''}>كل الطلبات المسموح بها</option><option value="unassigned" ${queueFilter==='unassigned'?'selected':''}>طلبات جديدة غير معيّنة</option></select></div><div class="field"><label for="status-filter">حالة الطلب</label><select id="status-filter" class="select"><option value="" ${!orderStatusFilter?'selected':''}>كل الحالات</option>${Object.entries(labels).map(([k,v])=>`<option value="${k}" ${orderStatusFilter===k?'selected':''}>${esc(v)}</option>`).join('')}</select></div><button class="btn outline small queue-refresh" id="refresh-orders" type="button">تحديث القائمة</button></div>${queueFilter==='unassigned'?'<p class="queue-inbox-note">المسودات لا تظهر هنا قبل أن يرسلها العميل.</p>':''}<div class="queue-order-list">${cards}</div><div class="actions"><button class="btn outline small" id="prev" ${currentPage<=1?'disabled':''}>السابق</button><span class="text-muted">صفحة ${currentPage} من ${totalPages}</span><button class="btn outline small" id="next" ${currentPage>=totalPages?'disabled':''}>التالي</button></div></div></section><section id="admin-detail">${selected?'':'<div class="queue-detail-empty"><strong>تفاصيل الطلب</strong><p>اختر طلبًا من القائمة لمراجعة بياناته وإجراءاته.</p></div>'}</section></div>`;
    w.querySelectorAll('[data-id]').forEach(button=>button.onclick=()=>loadDetail(button.dataset.id));
    w.querySelector('#prev').onclick=()=>{currentPage=Math.max(1,currentPage-1);void loadOrders()};
    w.querySelector('#next').onclick=()=>{currentPage=Math.min(totalPages,currentPage+1);void loadOrders()};
    w.querySelector('#queue-filter').onchange=event=>{queueFilter=event.target.value;orderStatusFilter='';currentPage=1;selected=null;void loadOrders()};
    w.querySelector('#status-filter').onchange=event=>{orderStatusFilter=event.target.value;currentPage=1;selected=null;void loadOrders()};
    w.querySelector('#refresh-orders').onclick=()=>void refreshOrdersPreservingDetail();
    if(selected)void loadDetail(selected);
   }catch(error){
    w.innerHTML=`<section class="panel error"><div class="panel-body"><h2>تعذر تحميل صندوق الطلبات</h2><p>${esc(error.message||'تحقق من صلاحياتك واتصال الخدمة.')}</p><button class="btn outline small" id="retry-order-queue" type="button">إعادة المحاولة</button></div></section>`;
    w.querySelector('#retry-order-queue').onclick=()=>void loadOrders();
   }
  }
  function orderPriority(order){
   if(order.status==='SUBMITTED'&&!order.managerId)return 0;
   if(order.status==='CHANGES_REQUESTED')return 1;
   if(order.status==='SUBMITTED')return 2;
   if(order.status==='APPROVED')return 3;
   return 4;
  }
 async function refreshOrdersPreservingDetail(){await loadOrders()}
   async function loadDetail(id){selected=id;document.querySelectorAll('.queue-order-card').forEach(card=>card.classList.toggle('is-selected',card.querySelector('[data-id]')?.dataset.id===id));let slot=document.getElementById('admin-detail');slot.innerHTML='<section class="panel loading"><span class="skeleton"></span></section>';try{detail=await A.adminOrder(id);slot.innerHTML=detailHTML(detail);wireAdminDetail()}catch(e){slot.innerHTML=`<section class="panel error">تعذر تحميل الطلب: ${esc(e.message)} <button class="btn outline small" onclick="location.reload()">إعادة المحاولة</button></section>`}}
  function detailHTML(d){let o=d.order,p=d.account?.profile||o.profile,mayReview=has('customers.review'),mayActivate=has('customers.activate'),mayAssign=has('customers.manage_all'),mayAction=mayReview||mayActivate||mayAssign,employees=session.employees||[],manager=employees.find(x=>x._id===o.managerId);
    const copilot=window.ThanarahWorkflowCopilot?.buildBrief(d,session.permissions,session.employeeId,employees);
    const copilotMarkup=copilot?`<aside class="admin-review-guide workflow-copilot" role="status"><strong>${esc(copilot.title)}</strong>${copilot.summary?.length?`<ul>${copilot.summary.map(line=>`<li>${esc(line)}</li>`).join('')}</ul>`:''}<ul>${copilot.steps.map(step=>`<li class="workflow-copilot-${esc(step.tone)}">${esc(step.text)}</li>`).join('')}</ul><small>${esc(copilot.disclosure)}</small>${copilot.action?`<button class="btn outline small" type="button" data-copilot-action="${esc(copilot.action)}">${copilot.action==='claim'?'استلام الطلب المقترح':'تجهيز الإجراء المقترح'}</button>`:''}</aside>`:'';
    return `<section class="panel"><div class="panel-head"><h2>مراجعة الطلب</h2><div class="customer-file-actions"><span class="tag">${labels[o.status]||esc(o.status)}</span><button class="btn outline small" type="button" data-customer-file="${esc(o.customerId)}">ملف العميل</button></div></div><div class="panel-body stack">${copilotMarkup}<div><b>${esc(p?.displayName||'—')}</b><div class="text-muted">${esc(p?.legalName||'')} · ${esc(p?.city||'')} · ${esc(d.account?.email||'')}</div><div class="text-muted">السجل التجاري: ${esc(p?.registrationNumber||'—')} · الرقم الضريبي: ${esc(p?.taxNumber||'—')} · الجوال: ${esc(p?.phoneE164||'—')}</div><div class="text-muted">${o.purpose==='RENEWAL'?'طلب تجديد · دورة جديدة':'طلب جديد'} · ${esc(o.packageCode)}${termSuffix(o)} · الإصدار ${o.version}${o.preliminary?' · طلب أولي بلا التزام مالي':''}</div><div class="text-muted">مسؤول الحساب: ${esc(manager?.data?.name|| (o.managerId?'موظف معيّن':'غير معيّن'))}</div></div>${o.reason?`<div class="statusline">${esc(o.reason)}</div>`:''}
   ${mayAction?`<form id="action-form" class="stack"><div class="field"><label for="admin-action">الإجراء</label><select id="admin-action" class="select" name="action">${mayAssign?`<option value="assign" ${!o.managerId?'selected':''}>تعيين مسؤول</option>`:''}${mayReview?'<option value="request_changes">طلب استكمال</option><option value="reject">رفض الطلب</option>':''}${mayReview&&o.preliminary&&o.managerId&&['SUBMITTED','APPROVED'].includes(o.status)?`<option value="send_final_terms">إرسال الشروط النهائية عبر البريد</option>`:''}${mayActivate&&o.managerId&&['SUBMITTED','APPROVED'].includes(o.status)?`<option value="activate" ${o.managerId?'selected':''}>تفعيل العميل</option>`:''}</select></div><div class="field"><label for="admin-reason">ملاحظة داخلية <span class="text-muted">(اختيارية)</span></label><textarea id="admin-reason" class="textarea" name="reason" placeholder="تُطلب فقط عند رفض الطلب أو طلب استكمال"></textarea></div>${mayReview&&o.preliminary&&o.managerId?`<div class="field" data-final-terms-field hidden style="display:none"><label for="admin-final-terms">الشروط النهائية للعميل</label><textarea id="admin-final-terms" class="textarea" name="finalTermsText">${esc(o.finalTerms?.text||'')}</textarea><small class="text-muted">سيُرسل النص إلى بريد العميل؛ وتُسجّل موافقته اختياريًا داخل حسابه.</small></div>`:''}${mayAssign?`<div class="field" data-assign-field><label for="admin-manager">مسؤول الحساب</label><select id="admin-manager" class="select" name="managerId"><option value="">اختر موظفًا</option>${employees.filter(e=>e.data?.status==='ACTIVE').map(e=>`<option value="${esc(e._id)}" ${o.managerId===e._id?'selected':''}>${esc(e.data?.name||e._id)}</option>`).join('')}</select></div>`:''}<button class="btn primary" id="action-submit">تنفيذ الإجراء</button>${mayActivate?'<p class="text-muted">العيادة والاشتراك يُجهزهما النظام تلقائيًا عند إرسال الطلب. بعد تعيين الموظف، يمكن التفعيل مباشرة. مراجعة المستندات وموافقة العميل على الشروط اختيارية للتفعيل؛ وإثبات التحويل ومراجعته المالية يظلان منفصلين.</p>':''}</form>`:''}
  ${mayActivate?`<div class="notice">يُنشئ النظام العيادة والاشتراك ويجهز تخزين البيانات تلقائيًا عند إرسال الطلب. لا يصدر فاتورة ولا يسجل دفعة؛ ويُفتح وصول العميل بعد تعيين الموظف وتفعيل الطلب.</div>`:''}
  <section><h3>مراجعة المستندات</h3>${(d.documents||[]).map(doc=>{const receipt=doc.key==='bank-transfer-receipt',reviewable=doc.status==='PENDING'&&(receipt?['APPROVED','ACTIVE','DELIVERED'].includes(o.status):o.status==='SUBMITTED');return `<div class="row"><div><b>${esc(doc.fileName)}</b><div class="text-muted">${esc(doc.key)} · ${esc(documentStatus(doc.status))}${doc.reason?' · '+esc(doc.reason):''}</div>${receipt?'<small class="text-muted">قبول الإيصال يراجع الملف فقط ولا يسجل السداد.</small>':''}${mayReview&&doc.status==='PENDING'&&!reviewable?`<small class="text-muted">${receipt?'تُتاح مراجعة الإيصال بعد اعتماد الطلب أو تفعيله أو تسليمه.':'تُتاح مراجعة المستند عند انتظار مراجعة الطلب.'}</small>`:''}</div><div><button class="btn outline small" data-dl="${esc(doc._id)}">تنزيل محمي</button>${mayReview&&reviewable?` <button class="btn outline small" data-review="${esc(doc._id)}" data-decision="APPROVED">${receipt?'قبول الإيصال':'قبول'}</button> <button class="btn danger small" data-review="${esc(doc._id)}" data-decision="REJECTED">رفض</button>`:''}</div></div>`}).join('')||'<p class="text-muted">لا توجد مستندات مرفوعة.</p>'}</section>
  ${has('finance.read')||has('finance.manage')||has('finance.post')?`<section class="panel"><div class="panel-head"><h3>الفاتورة</h3></div><div class="panel-body">${(d.invoices||[]).map(i=>`<div class="row"><div>${esc(i.number||'مسودة')} · ${esc(invoiceStatus(i.status))}<div class="text-muted">${esc(i.description)} · المجموع ${money(i.totalMinor)}${i.status==='DRAFT'?' · مسودة غير صادرة وليست إقرار امتثال ضريبي':''}</div></div><div>${i.status==='DRAFT'&&has('finance.post')?`<button class="btn outline small" data-invoice="${esc(i._id)}" data-invact="issue">إصدار</button>`:''}${i.status==='ISSUED'&&(has('finance.manage')||has('finance.post'))?`<button class="btn outline small" data-invoice="${esc(i._id)}" data-invact="link_payment">ربط تحويل معتمد</button>`:''}${i.status!=='VOID'&&i.status!=='PAID'&&(has('finance.manage')||has('finance.post'))?` <button class="btn danger small" data-invoice="${esc(i._id)}" data-invact="void">إبطال</button>`:''}</div></div>`).join('')||''}
  ${has('finance.manage')||has('finance.post')?`<form id="invoice-form" class="form-grid"><div class="field"><label for="invoice-subtotal">المبلغ الأساسي المُدخل بالهللات</label><input id="invoice-subtotal" class="input" type="number" min="0" step="1" inputmode="numeric" name="subtotalMinor" value="${esc(termPrice(o))}" required></div><div class="field"><label for="invoice-tax">قيمة الضريبة المُدخلة بالهللات (لا تُحسب تلقائيًا)</label><input id="invoice-tax" class="input" type="number" min="0" step="1" inputmode="numeric" name="taxMinor" required></div><div class="field"><label for="invoice-due">تاريخ الاستحقاق</label><input id="invoice-due" class="input" type="date" name="dueDate" required></div><div class="field span2"><label for="invoice-description">الوصف</label><input id="invoice-description" class="input" name="description" value="${o.term?esc('اشتراك ثنارة '+o.packageCode+termSuffix(o)):''}" required></div><div class="span2"><button class="btn outline" type="submit">إنشاء مسودة فاتورة</button></div><p class="text-muted span2">أدخل المبلغ والضريبة يدويًا كهللات صحيحة؛ لا يُستنتج معدل ضريبة أو اعتماد ضريبي.</p></form>`:''}<p class="text-muted">الإصدار يتطلب سياسة بائع منشورة ومراجعة مالية مستقلة واشتراكًا نشطًا. لا يمكن وضع علامة مدفوع يدويًا؛ الربط يتم بمراجعة تحويل حقيقي.</p></div></section>`:''}
  <section><h3>الأحداث بالترتيب الزمني</h3>${(d.events||[]).slice().sort((a,b)=>new Date(a.at)-new Date(b.at)).map(ev=>`<div class="event"><time>${new Date(ev.at).toLocaleString('ar-SA')}</time><span>${esc(eventLabel(ev.action))}${ev.reason?' · '+esc(ev.reason):''}</span></div>`).join('')||'<p class="text-muted">لا يوجد سجل بعد.</p>'}</section></div></section>`}
 function wireAdminDetail(){
    const order=detail?.order;
    if(order){
      const actionSelect=document.getElementById('admin-action');
      const activeEmployees=(session.employees||[]).filter(employee=>employee.data?.status==='ACTIVE');
      const documents=Array.isArray(detail.documents)?detail.documents:[];
      documents.filter(doc=>doc.key==='bank-transfer-receipt').forEach(doc=>{
        const downloadButton=Array.from(document.querySelectorAll('[data-dl]')).find(button=>button.dataset.dl===doc._id);
        const row=downloadButton?.closest('.row');
        if(!row)return;
        const approveButton=Array.from(row.querySelectorAll('[data-review]')).find(button=>button.dataset.decision==='APPROVED');
        if(approveButton)approveButton.textContent='قبول المستند';
        const note=document.createElement('small');
        note.className='text-muted';
        note.textContent='قبول المستند لا يثبت السداد ولا يفعّل الاشتراك.';
        row.querySelector(':scope > div')?.append(note);
      });
      const mayAssign=has('customers.manage_all');
      const mayReview=has('customers.review');
      const mayActivate=has('customers.activate');
      const employeeDirectoryAction=has('people.manage')||session.isRoot
        ? '<a href="/company/">بوابة الشركة ← الموظفون والصلاحيات</a>'
        : '<p>اطلب من مسؤول مخوّل في بوابة الشركة إضافة موظف وربط حسابه.</p>';
      const canClaim=mayReview&&Boolean(session.employeeId)&&order.status==='SUBMITTED'&&!order.managerId;
      if(actionSelect){
        if(!activeEmployees.length||!mayAssign||order.open===false)actionSelect.querySelector('[value="assign"]')?.remove();
        if(canClaim)actionSelect.insertAdjacentHTML('afterbegin','<option value="claim">استلام الطلب لنفسي</option>');
        else actionSelect.querySelector('[value="claim"]')?.remove();
        if(!mayReview||!['SUBMITTED','APPROVED'].includes(order.status)){
          actionSelect.querySelector('[value="request_changes"]')?.remove();
          actionSelect.querySelector('[value="reject"]')?.remove();
        }
        if(!mayActivate||!order.managerId||!['SUBMITTED','APPROVED'].includes(order.status)||order.open===false)
          actionSelect.querySelector('[value="activate"]')?.remove();
        if(!actionSelect.options.length)document.getElementById('action-form')?.remove();
      }
      const managerSelect=document.getElementById('admin-manager');
      if(managerSelect){
        if(!activeEmployees.length)managerSelect.closest('.field')?.remove();
        else managerSelect.insertAdjacentHTML('afterend','<small class="admin-review-help">اختر موظفًا نشطًا مخولًا بإدارة حسابات العملاء. يتحقق الخادم من الصلاحية عند الحفظ.</small>');
      }
      let guidance='';
      if(order.status==='SUBMITTED'&&!order.managerId&&mayAssign&&!activeEmployees.length&&!canClaim){
        guidance=`<aside class="admin-review-guide" role="note"><strong>لا يوجد موظف نشط لتعيين الطلب.</strong><p>أضف موظفًا نشطًا واربط حسابه بصلاحية إدارة العملاء.</p>${employeeDirectoryAction}</aside>`;
      }else if(order.status==='SUBMITTED'&&!order.managerId&&mayReview&&!session.employeeId&&!mayAssign){
        guidance='<aside class="admin-review-guide" role="note"><strong>هذا الحساب غير مربوط بملف موظف داخلي.</strong><p>لا يمكن استلام الطلب لنفسك من هذا الحساب. اطلب من مسؤول مخوّل تعيين موظف مسؤول عن الطلب.</p></aside>';
      }else if(['SUBMITTED','APPROVED'].includes(order.status)&&order.managerId&&mayActivate){
         guidance='<aside class="admin-review-guide is-ready" role="note"><strong>الموظف المسؤول معيّن.</strong><p>العيادة والاشتراك مرتبطان بالطلب تلقائيًا. فعّل العميل مباشرة دون اختيارهما. مراجعة المستندات وموافقة العميل على الشروط اختيارية للتفعيل.</p></aside>';
      }
      const form=document.getElementById('action-form');
      const detailsSection=document.querySelector('#admin-detail .panel-body > section');
      if(guidance){
        if(form)form.insertAdjacentHTML('beforebegin',guidance);
        else detailsSection?.insertAdjacentHTML('beforebegin',guidance);
      }
       const syncActionFields=()=>{
         const action=actionSelect?.value;
         const assigning=action==='assign';
         const sendingFinalTerms=action==='send_final_terms';
         const reasonField=document.getElementById('admin-reason');
         if(managerSelect?.isConnected){
           const assignmentField=managerSelect.closest('[data-assign-field]');
           if(assignmentField){
             assignmentField.hidden=!assigning;
             assignmentField.style.display=assigning?'':'none';
           }
           managerSelect.disabled=!assigning;
           managerSelect.required=assigning;
         }
         const finalTermsField=document.querySelector('[data-final-terms-field]');
         const finalTermsInput=document.getElementById('admin-final-terms');
         if(finalTermsField){
           finalTermsField.hidden=!sendingFinalTerms;
           finalTermsField.style.display=sendingFinalTerms?'':'none';
         }
         if(finalTermsInput){
           finalTermsInput.disabled=!sendingFinalTerms;
           finalTermsInput.required=sendingFinalTerms;
         }
         if(reasonField)reasonField.required=['request_changes','reject'].includes(action);
       };
       actionSelect?.addEventListener('change',syncActionFields);
       syncActionFields();
    }
     document.querySelectorAll('[data-copilot-action]').forEach(button=>button.addEventListener('click',()=>{
       const action=document.getElementById('admin-action');
       if(!action||!Array.from(action.options).some(option=>option.value===button.dataset.copilotAction)){
         toast('الإجراء المقترح غير متاح لصلاحيات حسابك الحالية.',true);
         return;
       }
       if(button.dataset.copilotAction==='claim'&&detail?.order){
         const order=detail.order;
         if(!window.confirm('هل تريد استلام هذا الطلب إلى حسابك؟ سيسجل النظام الإجراء في سجل التدقيق.'))return;
         const key=`admin-action:${order._id}:claim`;
         button.disabled=true;
         void call(key,id=>A.adminAction(order._id,{
           operationId:id,version:order.version,action:'claim',
           reason:'استلام الطلب من مساعد سير العمل بعد موافقة الموظف',
         })).then(async()=>{
           operation=null;toast('تم استلام الطلب وتسجيله.');await loadDetail(order._id);await refreshOrdersPreservingDetail();
         }).catch(error=>toast(error.message||'تعذر استلام الطلب.',true))
          .finally(()=>{button.disabled=false});
         return;
       }
       action.value=button.dataset.copilotAction;
       action.dispatchEvent(new Event('change'));
       action.scrollIntoView({behavior:'smooth',block:'center'});
     }));
   document.querySelectorAll('[data-customer-file]').forEach(button=>button.addEventListener('click',()=>void loadCustomerFile(button.dataset.customerFile)));
  const freeze=form=>{form.querySelectorAll('input,textarea').forEach(el=>{el.readOnly=true;el.setAttribute('aria-readonly','true')});form.querySelectorAll('select').forEach(el=>{el.style.pointerEvents='none';el.tabIndex=-1;el.setAttribute('aria-disabled','true')});const b=form.querySelector('button[type=submit],button:not([type])');if(b)b.textContent='إعادة المحاولة بالبيانات نفسها'};
  const thaw=form=>{form.querySelectorAll('input,textarea').forEach(el=>{el.readOnly=false;el.removeAttribute('aria-readonly')});form.querySelectorAll('select').forEach(el=>{el.style.pointerEvents='';el.tabIndex=0;el.removeAttribute('aria-disabled')});const b=form.querySelector('button[type=submit],button:not([type])');if(b)b.textContent=form.id==='invoice-form'?'إنشاء مسودة فاتورة':'تنفيذ الإجراء'};
    let form=document.getElementById('action-form');
    if(form)form.onsubmit=async e=>{
      e.preventDefault();
      const button=form.querySelector('button'),values=Object.fromEntries(new FormData(form));
      if(values.action==='assign'&&!values.managerId){toast('اختر موظفًا نشطًا قبل تعيين مسؤول الحساب.',true);return}
      const key='admin-action:'+detail.order._id+':'+values.action;
      button.disabled=true;
      try{
        await call(key,id=>A.adminAction(detail.order._id,{
          operationId:id,
          version:detail.order.version,
          action:values.action,
          ...(values.reason?.trim()?{reason:values.reason.trim()}:{}),
          ...(values.action==='assign'&&values.managerId?{managerId:values.managerId}:{}),
          ...(values.action==='send_final_terms'&&values.finalTermsText?.trim()?{finalTermsText:values.finalTermsText.trim()}:{}),
        }));
        operation=null;
        toast(values.action==='send_final_terms'?'أُرسلت الشروط إلى بريد العميل؛ وتُسجل الموافقة داخل حسابه.':'تم تسجيل الإجراء.');
        await loadDetail(detail.order._id);
        await refreshOrdersPreservingDetail();
      }catch(error){
        if(!error.status||error.status>=500)freeze(form);else thaw(form);
        toast(error.message||'تعذر الإجراء.',true);
      }finally{button.disabled=false}
    };
  document.querySelectorAll('[data-dl]').forEach(b=>b.onclick=async()=>{b.disabled=true;try{await A.adminDownloadDocument(b.dataset.dl)}catch(e){toast(e.message||'تعذر تنزيل الملف.',true)}finally{b.disabled=false}});
  document.querySelectorAll('[data-review]').forEach(b=>b.onclick=async()=>{let key='doc:'+b.dataset.review+':'+b.dataset.decision;if(operation&&operation.key!==key){toast('أعد المحاولة بالبيانات نفسها للعملية السابقة أولًا.',true);return}let reason=operation?.key===key?operation.reason:(b.dataset.decision==='REJECTED'?prompt('اكتب سبب رفض المستند:'):'مقبول');if(b.dataset.decision==='REJECTED'&&!reason)return;if(!operation)operation={key,id:op(),reason};b.disabled=true;try{await call(key,id=>A.reviewDocument(b.dataset.review,{operationId:id,version:(detail.documents||[]).find(d=>d._id===b.dataset.review).version,decision:b.dataset.decision,reason}));operation=null;toast('تمت مراجعة المستند.');await loadDetail(detail.order._id)}catch(e){toast(e.message||'تعذرت مراجعة الملف.',true)}finally{b.disabled=false}});
  let invf=document.getElementById('invoice-form');if(invf)invf.onsubmit=async e=>{e.preventDefault();let b=invf.querySelector('button'),v=Object.fromEntries(new FormData(invf));if(!/^[0-9]+$/.test(v.subtotalMinor)||!/^[0-9]+$/.test(v.taxMinor)||!/^\d{4}-\d{2}-\d{2}$/.test(v.dueDate)){toast('أدخل المبالغ بالهللات كأعداد صحيحة، ووصف تاريخًا بصيغة YYYY-MM-DD.',true);return}b.disabled=true;try{await call('invoice:'+detail.order._id,id=>A.createInvoice(detail.order._id,{operationId:id,subtotalMinor:v.subtotalMinor,taxMinor:v.taxMinor,description:v.description,dueDate:v.dueDate}));operation=null;toast('أنشئت مسودة الفاتورة.');await loadDetail(detail.order._id)}catch(x){if(!x.status||x.status>=500)freeze(invf);else thaw(invf);toast(x.message||'تعذر إنشاء الفاتورة.',true)}finally{b.disabled=false}};
  document.querySelectorAll('[data-invoice]').forEach(b=>b.onclick=async()=>{let key='invoiceAction:'+b.dataset.invoice+':'+b.dataset.invact;if(operation&&operation.key!==key){toast('أعد المحاولة بالبيانات نفسها للعملية السابقة أولًا.',true);return}let prior=operation?.key===key?operation:null,transferId=prior?.transferId||(b.dataset.invact==='link_payment'?prompt('أدخل معرّف التحويل المعتمد المطابق لهذا الاشتراك:'):undefined);if(b.dataset.invact==='link_payment'&&!transferId)return;let reason=prior?.reason||(b.dataset.invact==='issue'?prompt('سبب الإصدار (تأكد من المراجعة المستقلة):'):b.dataset.invact==='void'?prompt('سبب الإبطال:'):'ربط تحويل معتمد عبر المراجعة المالية');if(reason===null)return;if(!operation)operation={key,id:op(),reason,transferId};b.disabled=true;try{await call(key,id=>A.invoiceAction(b.dataset.invoice,{operationId:id,version:(detail.invoices||[]).find(i=>i._id===b.dataset.invoice).version,action:b.dataset.invact,reason,...(transferId?{transferId}:{})}));operation=null;toast('تم تحديث الفاتورة.');await loadDetail(detail.order._id)}catch(e){toast(e.message||'تعذر الإجراء المالي.',true)}finally{b.disabled=false}})
 }
  async function loadCustomerFile(customerId){
   const slot=document.getElementById('admin-detail');slot.innerHTML='<section class="panel loading"><span class="skeleton"></span></section>';
   try{const data=await A.customerFile(customerId);slot.innerHTML=customerFileHTML(data);slot.querySelector('[data-back-order]')?.addEventListener('click',()=>loadDetail(selected));slot.querySelectorAll('[data-open-order]').forEach(button=>button.addEventListener('click',()=>loadDetail(button.dataset.openOrder)))}
   catch(error){slot.innerHTML=`<section class="panel error"><div class="panel-body"><h2>تعذر فتح ملف العميل</h2><p>${esc(error.message||'تحقق من صلاحيات حسابك.')}</p><button class="btn outline small" type="button" data-back-order>العودة للطلب</button></div></section>`;slot.querySelector('[data-back-order]')?.addEventListener('click',()=>loadDetail(selected))}
  }
  function customerFileHTML(data){
   const p=data.profile||{},date=value=>value?new Date(value).toLocaleDateString('ar-SA'):'—';
   const status=value=>({DRAFT:'مسودة',SUBMITTED:'مرسل',CHANGES_REQUESTED:'مطلوب استكمال',REJECTED:'مرفوض',APPROVED:'مقبول',ACTIVE:'نشط',DELIVERED:'تم التسليم',CANCELLED:'ملغى',PENDING_REVIEW:'بانتظار المراجعة',PLANNING:'تخطيط',PAUSED:'متوقف',ARCHIVED:'مؤرشف',PUBLISHED:'منشور',NOT_CREATED:'غير منشور',NOT_MANAGED:'غير مدعوم هنا',VERIFIED:'موثق',PENDING_VERIFICATION:'بانتظار التحقق',NOT_CONNECTED:'غير مربوط',SUSPENDED:'موقوف',DEACTIVATED:'غير نشط'})[value]||value||'—';
   const ordersMarkup=(data.orders||[]).map(order=>`<div class="row"><div><b>${esc(order.purpose==='RENEWAL'?'تجديد':'طلب جديد')}${termSuffix(order)} · ${esc(order.packageCode)}</b><div class="text-muted">${esc(date(order.createdAt))} · ${order.preliminary?'أولي بلا التزام مالي':'طلب فعلي'}</div>${order.reason?`<div class="text-muted">${esc(order.reason)}</div>`:''}</div><div><span class="tag">${esc(status(order.status))}</span><button class="btn outline small" type="button" data-open-order="${esc(order.id)}">فتح الطلب</button></div></div>`).join('')||'<p class="text-muted">لا توجد طلبات محفوظة.</p>';
   const clinics=(data.tenants||[]).map(tenant=>`<article class="customer-file-card"><div class="customer-file-card-head"><div><h3>${esc(tenant.displayName||tenant.legalName)}</h3><span class="text-muted"><bdi dir="ltr">${esc(tenant.slug)}</bdi> · ${esc(status(tenant.status))}</span></div></div><div class="customer-file-grid"><div><small>الموقع</small><strong>${esc(status(tenant.website?.status))}</strong></div><div><small>المعرّف المنشور</small><strong dir="ltr">${esc(tenant.website?.slug||'—')}</strong></div><div><small>النطاق المخصص</small><strong>${tenant.website?.customDomain==='NOT_MANAGED'?'غير مربوط داخل ثنارة':'—'}</strong></div><div><small>تاريخ النشر</small><strong>${esc(date(tenant.website?.publishedAt))}</strong></div></div>${tenant.website?.publicPath?`<a class="btn outline small" href="${esc(tenant.website.publicPath)}" target="_blank" rel="noopener noreferrer">فتح الموقع المنشور</a>`:''}${(tenant.subscription||[]).map(sub=>`<div class="row"><div><b>اشتراك ${esc(sub.planName)}</b><div class="text-muted">${esc(date(sub.startsAt))} – ${esc(date(sub.endsAt))}</div></div><span class="tag">${esc(status(sub.status))}</span></div>`).join('')||'<p class="text-muted">لا يوجد اشتراك مرتبط بهذا الطلب.</p>'}</article>`).join('')||'<p class="text-muted">لم تُربط عيادة بطلب العميل بعد.</p>';
   const projectMarkup=data.access?.canReadProjects?`<section><h3>مشاريع العميل وGitHub</h3>${(data.projects||[]).map(project=>`<div class="row"><div><b>${esc(project.name)}</b><div class="text-muted">${esc(project.summary||'')} · ${esc(project.mode==='SOFTWARE_PROJECT'?'مشروع برمجي':'موقع مستقل')} · ${esc(status(project.status))}</div>${project.repository?`<div class="text-muted">GitHub: ${esc(project.repository.fullName||'—')} · ${esc(status(project.repository.status))}</div>`:''}</div>${project.repository?.url?`<a class="btn outline small" href="${esc(project.repository.url)}" target="_blank" rel="noopener noreferrer">فتح المستودع</a>`:''}</div>`).join('')||'<p class="text-muted">لا توجد مشاريع مرتبطة.</p>'}</section>`:'<section><h3>مشاريع العميل وGitHub</h3><p class="text-muted">هذا الجزء يتطلب صلاحية إدارة المشاريع؛ لم تُعرض بياناته لحسابك.</p></section>';
   const financeMarkup=data.access?.canReadFinance?`<section><h3>الفواتير والتحويلات</h3>${(data.invoices||[]).map(invoice=>`<div class="row"><div><b>${esc(invoice.number||'فاتورة غير مرقمة')}</b><div class="text-muted">${esc(invoice.totalMinor)} ${esc(invoice.currency)} · استحقاق ${esc(invoice.dueDate)}</div></div><span class="tag">${esc(status(invoice.status))}</span></div>`).join('')}${(data.transfers||[]).map(transfer=>`<div class="row"><div><b>إيصال تحويل</b><div class="text-muted">${esc(date(transfer.submittedAt))}${transfer.reviewReason?` · ${esc(transfer.reviewReason)}`:''}</div></div><span class="tag">${esc(status(transfer.status))}</span></div>`).join('')||'<p class="text-muted">لا توجد تحويلات مسجلة.</p>'}</section>`:'<section><h3>الفواتير والتحويلات</h3><p class="text-muted">لا تظهر التفاصيل المالية دون صلاحية المالية.</p></section>';
   const docs=(data.documents||[]).map(doc=>`<div class="row"><div><b>${esc(doc.fileName)}</b><div class="text-muted">${esc(doc.key)} · ${esc(date(doc.uploadedAt))}${doc.reason?` · ${esc(doc.reason)}`:''}</div></div><span class="tag">${esc(status(doc.status))}</span></div>`).join('')||'<p class="text-muted">لا توجد مستندات للطلبات.</p>';
   return `<section class="panel"><div class="panel-head"><div><h2>ملف العميل</h2><span class="text-muted">${esc(p.displayName||data.account?.fullName)} · آخر تحديث ${esc(date(data.account?.updatedAt))}</span></div><button class="btn outline small" type="button" data-back-order>العودة للطلب</button></div><div class="panel-body stack"><div class="customer-file-card"><h3>الحساب والمنشأة</h3><div class="customer-file-grid"><div><small>اسم الحساب</small><strong>${esc(data.account?.fullName)}</strong></div><div><small>البريد</small><strong><a href="mailto:${esc(data.account?.email)}">${esc(data.account?.email)}</a></strong></div><div><small>حالة التحقق</small><strong>${esc(status(data.account?.phoneVerification))}</strong></div><div><small>السجل التجاري</small><strong>${esc(p.registrationNumber)}</strong></div><div><small>الرقم الضريبي</small><strong>${esc(p.taxNumber||'—')}</strong></div><div><small>المدينة</small><strong>${esc(p.city)}</strong></div><div><small>ممثل المنشأة</small><strong>${esc(p.contactName)}</strong></div><div><small>الجوال</small><strong dir="ltr">${esc(p.phoneE164)}</strong></div><div class="span2"><small>العنوان</small><strong>${esc(p.address)}</strong></div></div></div><section><h3>سجل الطلبات</h3>${ordersMarkup}</section><section><h3>العيادة والموقع</h3>${clinics}</section>${financeMarkup}${projectMarkup}<section><h3>مستندات الطلبات</h3>${docs}</section><section><h3>الاستخدام المسجل</h3><div class="customer-file-card"><div class="customer-file-grid"><div><small>مشاريع البرمجيات والمواقع</small><strong>${esc(data.usage?.projectCount??'—')}</strong></div><div><small>طلبات التعديل المسجلة</small><strong>${esc(data.usage?.projectChangeCount??'—')}</strong></div><div><small>استخدام الميزات الطبية</small><strong>غير مقاس</strong></div></div><p class="text-muted">${esc(data.usage?.note||'لا توجد بيانات استخدام موثوقة.')}</p></div></section></div></section>`;
  }
  async function loadInquiries(cursor){
   const w=document.getElementById('workspace');w.innerHTML='<section class="panel loading"><span class="skeleton"></span></section>';
   try{
    const result=await A.adminInquiries({cursor,status:inquiryStatusFilter==='ALL'?undefined:inquiryStatusFilter});inquiries=(result.items||[]).slice().sort((left,right)=>inquiryPriority(left)-inquiryPriority(right)||(Date.parse(right.receivedAt)||0)-(Date.parse(left.receivedAt)||0));
    let visible=inquiryStatusFilter==='ALL'?inquiries:inquiries.filter(item=>item.status===inquiryStatusFilter);
    if(selectedInquiry)selectedInquiry=visible.find(item=>item.id===selectedInquiry.id)||null;
    const cards=visible.map(item=>`${item.status==='NEW'&&!item.managerId&&has('customers.manage_all')?`<label><input type="checkbox" data-spam="${esc(item.id)}"> تحديد ${esc(item.organization)}</label>`:''}<button class="inquiry-card ${selectedInquiry?.id===item.id?'is-selected':''}" type="button" data-inquiry="${esc(item.id)}"><span><b>${esc(item.organization)}</b><small>${esc(item.fullName)} · ${esc(item.topic)}</small></span><span class="tag">${esc(item.status==='NEW'?'جديد':item.status==='CLAIMED'?'قيد المتابعة':'مغلق')}</span><time>${esc(new Date(item.receivedAt).toLocaleDateString('ar-SA'))}</time></button>`).join('')||'<div class="empty queue-empty">لا توجد استفسارات في هذا النطاق.</div>';
    w.innerHTML=`<section class="queue-intro"><div><h2>استفسارات الموقع</h2><p>في كل صفحة، تظهر الاستفسارات غير المعيّنة أولًا، ثم الأحدث داخل كل حالة. الترتيب يستخدم الحالة والإسناد والتاريخ فقط.</p></div><strong class="queue-total">${visible.length} استفسار</strong></section><div class="grid-main"><section class="panel"><div class="panel-head"><h2>صندوق الاستفسارات</h2><button class="btn outline small" id="refresh-inquiries" type="button">تحديث</button></div><div class="panel-body"><div class="field"><label for="inquiry-status">الحالة</label><select id="inquiry-status" class="select"><option value="ALL" ${inquiryStatusFilter==='ALL'?'selected':''}>كل الحالات</option><option value="NEW" ${inquiryStatusFilter==='NEW'?'selected':''}>جديد</option><option value="CLAIMED" ${inquiryStatusFilter==='CLAIMED'?'selected':''}>قيد المتابعة</option><option value="CLOSED" ${inquiryStatusFilter==='CLOSED'?'selected':''}>مغلق</option></select></div><div class="inquiry-list">${cards}</div>${visible.some(item=>item.status==='NEW'&&!item.managerId)&&has('customers.manage_all')?'<button class="btn outline" id="spam-inquiries">تصنيف المحدد كمزعج</button>':''}${result.nextCursor?'<button class="btn outline" id="older-inquiries">استفسارات أقدم</button>':''}${cursor?'<button class="btn outline" id="latest-inquiries">الأحدث</button>':''}</div></section><section id="inquiry-detail">${selectedInquiry?inquiryDetailHTML(selectedInquiry):'<div class="queue-detail-empty"><strong>تفاصيل الاستفسار</strong><p>اختر استفسارًا من القائمة لمراجعته أو استلامه.</p></div>'}</section></div>`;
    w.querySelector('#older-inquiries')?.addEventListener('click',()=>void loadInquiries(result.nextCursor));
    w.querySelector('#latest-inquiries')?.addEventListener('click',()=>void loadInquiries());
    w.querySelector('#spam-inquiries')?.addEventListener('click',async event=>{
      const chosen=[...w.querySelectorAll('[data-spam]:checked')].map(el=>visible.find(item=>item.id===el.dataset.spam));
      if(!chosen.length)return toast('حدد الاستفسارات المزعجة أولاً.',true);
      if(!confirm(`إغلاق ${chosen.length} استفسار كمزعج؟ سيحذف نهائيًا بعد 30 يومًا ما لم تتم إعادة فتحه.`))return;
      event.currentTarget.disabled=true;
      try{for(const item of chosen)await A.inquiryAction(item.id,{operationId:op(),version:item.version,action:'spam',reason:'رسالة مزعجة — حذف بعد 30 يومًا ما لم يُعد فتحها'});toast('تم تصنيف المحدد كمزعج.');}
      catch{toast('تعذر تأكيد جميع التغييرات. راجع القائمة المحدثة.',true)}
      await loadInquiries(cursor);
    });
    w.querySelector('#refresh-inquiries').onclick=()=>void loadInquiries();
    w.querySelector('#inquiry-status').onchange=event=>{inquiryStatusFilter=event.target.value;selectedInquiry=null;void loadInquiries()};
    w.querySelectorAll('[data-inquiry]').forEach(button=>button.onclick=()=>{selectedInquiry=inquiries.find(item=>item.id===button.dataset.inquiry)||null;w.querySelectorAll('[data-inquiry]').forEach(card=>card.classList.toggle('is-selected',card.dataset.inquiry===selectedInquiry?.id));const detailSlot=w.querySelector('#inquiry-detail');detailSlot.innerHTML=selectedInquiry?inquiryDetailHTML(selectedInquiry):'<div class="queue-detail-empty"><strong>تفاصيل الاستفسار</strong><p>اختر استفسارًا من القائمة لمراجعته أو استلامه.</p></div>';wireInquiryDetail()});
    wireInquiryDetail();
   }catch(error){w.innerHTML=`<section class="panel error"><div class="panel-body"><h2>تعذر تحميل استفسارات العملاء</h2><p>${esc(error.message||'تحقق من الصلاحيات واتصال الخدمة.')}</p><button class="btn outline small" id="retry-inquiries" type="button">إعادة المحاولة</button></div></section>`;w.querySelector('#retry-inquiries').onclick=()=>void loadInquiries()}
  }
  function inquiryPriority(item){
   if(item.status==='NEW'&&!item.managerId)return 0;
   if(item.status==='NEW')return 1;
   if(item.status==='CLAIMED')return 2;
   return 3;
  }
  function inquiryDetailHTML(item){
   const canManage=has('customers.manage_all'),assignedToMe=Boolean(item.managerId&&item.managerId===session.employeeId);
   const canClose=item.status==='CLAIMED'&&(canManage||assignedToMe)&&(has('customers.manage')||has('customers.review')||canManage);
   const brief=window.ThanarahWorkflowCopilot?.buildInquiryBrief(item,session.permissions,session.employeeId,session.employees);
   const briefMarkup=brief?`<aside class="admin-review-guide workflow-copilot" role="status"><strong>${esc(brief.title)}</strong><ul>${brief.summary.map(line=>`<li>${esc(line)}</li>`).join('')}</ul><ul>${brief.steps.map(step=>`<li class="workflow-copilot-${esc(step.tone)}">${esc(step.text)}</li>`).join('')}</ul><small>${esc(brief.disclosure)}</small>${brief.action?`<button class="btn outline small" type="button" data-inquiry-copilot-action="${esc(brief.action)}">${brief.action==='claim'?'استلام الاستفسار المقترح':'تجهيز الإجراء المقترح'}</button>`:''}</aside>`:'';
   const actionForm=(action,label,assignment='')=>`<form class="inquiry-action-form" data-inquiry-action="${action}"><label class="field"><span>سبب الإجراء</span><textarea class="textarea" name="reason" minlength="3" maxlength="500" required placeholder="اكتب ملاحظة قصيرة توضح الإجراء"></textarea></label>${assignment}<button class="btn ${action==='close'?'outline':'primary'}" type="submit">${label}</button></form>`;
   const employeeOptions=(session.employees||[]).filter(employee=>employee.data?.status==='ACTIVE').map(employee=>`<option value="${esc(employee._id)}" ${item.managerId===employee._id?'selected':''}>${esc(employee.data?.name||employee._id)}</option>`).join('');
   return `<section class="panel"><div class="panel-head"><div><h2>${esc(item.organization)}</h2><span class="text-muted">${esc(item.reference)} · ${esc(new Date(item.receivedAt).toLocaleString('ar-SA'))}</span></div><span class="tag">${esc(item.status==='NEW'?'جديد':item.status==='CLAIMED'?'قيد المتابعة':'مغلق')}</span></div><div class="panel-body stack">${briefMarkup}<div class="customer-file-card"><h3>بيانات التواصل</h3><div class="customer-file-grid"><div><small>الاسم</small><strong>${esc(item.fullName)}</strong></div><div><small>البريد الإلكتروني</small><strong><a href="mailto:${esc(item.email)}">${esc(item.email)}</a></strong></div><div><small>الجوال</small><strong>${item.phone?`<a href="tel:${esc(item.phone)}" dir="ltr">${esc(item.phone)}</a>`:'—'}</strong></div><div><small>الباقة المطلوبة</small><strong>${esc(item.packageCode||'لم تحدد')}</strong></div><div><small>المسؤول</small><strong>${esc((session.employees||[]).find(employee=>employee._id===item.managerId)?.data?.name||(item.managerId?'موظف معيّن':'غير معيّن'))}</strong></div></div></div><section><h3>موضوع الرسالة</h3><p>${esc(item.message)}</p></section>${item.reason?`<div class="statusline">${esc(item.reason)}</div>`:''}<div class="inquiry-actions">${item.status==='NEW'&&has('customers.review')?actionForm('claim','استلام لنفسي'):''}${item.status!=='CLOSED'&&canManage?actionForm('assign','تعيين المسؤول',`<label class="field"><span>الموظف المسؤول</span><select name="managerId" class="select" required><option value="">اختر موظفًا</option>${employeeOptions}</select></label>`):''}${canClose?actionForm('close','إغلاق الاستفسار'):''}${item.status==='CLOSED'&&canManage?actionForm('reopen','إعادة فتح الاستفسار'):''}${item.status==='NEW'&&!has('customers.review')&&!canManage?'<p class="text-muted">يمكنك قراءة الاستفسار، لكن استلام الطلب أو توزيعه غير متاح لصلاحيات حسابك.</p>':''}<p class="text-muted">هذه الشاشة تحفظ الاستفسار وحالته داخل ثنارة. لا يوجد إرسال بريد أو واتساب تلقائي من هنا.</p></div></div></section>`;
  }
  function wireInquiryDetail(){
   document.querySelectorAll('[data-inquiry-copilot-action]').forEach(button=>button.addEventListener('click',()=>{
    if(button.dataset.inquiryCopilotAction==='claim'&&selectedInquiry){
     const item=selectedInquiry;
     if(!window.confirm('هل تريد استلام هذا الاستفسار إلى حسابك؟ سيسجل النظام الإجراء في سجل التدقيق.'))return;
     const key=`inquiry:${item.id}:claim`;
     button.disabled=true;
     void call(key,id=>A.inquiryAction(item.id,{
      operationId:id,version:item.version,action:'claim',
      reason:'استلام الاستفسار من مساعد سير العمل بعد موافقة الموظف',
     })).then(async()=>{
      operation=null;toast('تم استلام الاستفسار وتسجيله.');await loadInquiries();
     }).catch(error=>toast(error.message||'تعذر استلام الاستفسار.',true))
      .finally(()=>{button.disabled=false});
     return;
    }
    const form=Array.from(document.querySelectorAll('[data-inquiry-action]'))
     .find(candidate=>candidate.dataset.inquiryAction===button.dataset.inquiryCopilotAction);
    if(!form){toast('الإجراء المقترح غير متاح ضمن صلاحياتك الحالية.',true);return}
    form.scrollIntoView({behavior:'smooth',block:'center'});
    form.querySelector('textarea,select')?.focus({preventScroll:true});
   }));
   document.querySelectorAll('[data-inquiry-action]').forEach(form=>form.addEventListener('submit',async event=>{
    event.preventDefault();const action=form.dataset.inquiryAction,item=selectedInquiry;if(!item)return;
    const key=`inquiry:${item.id}:${action}`,values=Object.fromEntries(new FormData(form));
    if(operation&&operation.key!==key){toast('أعد المحاولة بالبيانات نفسها للعملية السابقة أولًا.',true);return}
    if(!operation)operation={key,id:op(),payload:{version:item.version,action,reason:values.reason,...(values.managerId?{managerId:values.managerId}:{})}};
    const button=form.querySelector('button[type="submit"]');button.disabled=true;
    try{await call(key,id=>A.inquiryAction(item.id,{...operation.payload,operationId:id}));operation=null;toast('تم تحديث حالة الاستفسار.');await loadInquiries()}
    catch(error){if(!error.status||error.status>=500){form.querySelectorAll('textarea,select').forEach(input=>{input.readOnly=true;input.disabled=true});button.textContent='إعادة المحاولة بالبيانات نفسها'}toast(error.message||'تعذر تحديث الاستفسار.',true)}
    finally{button.disabled=false}
   }));
  }
    async function loadCatalog(){let w=document.getElementById('workspace');w.innerHTML='<section class="panel loading"><span class="skeleton"></span></section>';try{catalogRecord=await A.adminCatalog();let d=catalogRecord.draft;d.packages=normalizePackages(d.packages);packageCodes=d.packages.map(item=>item.code);let warnDemo=String(d.termsText||'').includes('مسودة تجريبية')||(d.services||[]).some(x=>String(x.description||'').includes('مسودة تجريبية'))||(d.packages||[]).some(x=>String(x.description||'').includes('مسودة تجريبية'));w.innerHTML=`<section class="panel"><div class="panel-head"><div><h2>تحرير مسودة الكتالوج</h2><span class="text-muted">الإصدار ${catalogRecord.version} · المنشور ${catalogRecord.liveVersion||0}</span></div><span class="tag">${catalogRecord.publishedAt?'يوجد إصدار منشور':'لا يوجد إصدار منشور'}</span></div><div class="panel-body stack">${warnDemo?`<div class="notice">الأوصاف والمزايا مسودة تجريبية قابلة للتعديل. الطلب الأولي لا ينشئ التزامًا ماليًا عند الإرسال. يمكن تفعيل العيادة بعد تعيين مسؤول وربط متطلباتها التقنية، ويظل إثبات السداد منفصلًا بمراجعة مالية.</div>`:''}<div class="notice">التسجيل في الحساب واستقبال الطلبات إعدادان منفصلان. المسودة لا تظهر للعملاء حتى ينشرها مراجع مستقل.</div><div class="check"><input type="checkbox" id="reg-open" ${d.registrationOpen?'checked':''}><label for="reg-open">السماح بإنشاء حسابات العملاء</label></div><div class="check"><input type="checkbox" id="orders-open" ${d.ordersOpen?'checked':''}><label for="orders-open">السماح باستقبال طلبات جديدة</label></div><div class="field"><label>شروط تقديم الطلب والسياسات</label><button class="btn outline small" id="insert-terms-draft" type="button">إدراج مسودة للمراجعة غير المنشورة</button><textarea class="textarea" id="terms" required>${esc(d.termsText||'')}</textarea><span class="text-muted">المسودة تحتوي حقولًا غير محسومة وتُمنع من النشر حتى استكمالها ومراجعتها مستقلًا. لن تظهر للعملاء قبل النشر المستقل.</span></div>
 <div><h3>الخدمات</h3><div id="services-edit">${(d.services||[]).map((x,i)=>serviceEditor(x,i)).join('')}</div><button class="btn outline small" id="add-service">إضافة خدمة</button></div>
  <div><h3>الباقات المحددة</h3><div class="stack" id="packages-edit">${packageCodes.map(code=>packageEditor((d.packages||[]).find(x=>x.code===code)||{code,description:'',features:[],planId:null,priceMinor:null,published:false})).join('')}</div></div>
 <div><h3>متطلبات المستندات</h3><div id="docs-edit">${(d.documents||[]).map(docEditor).join('')}</div><button class="btn outline small" id="add-doc">إضافة متطلب</button></div>
 <div><h3>سياسة البائع</h3><p class="text-muted">يمكن إبقاؤها فارغة؛ الفوترة لا تتاح قبل اعتماد سياسة منشورة مستقلة.</p><div class="form-grid">${[['name','اسم البائع'],['address','العنوان'],['taxNumber','الرقم الضريبي'],['prefix','بادئة الفاتورة']].map(([k,l])=>`<div class="field"><label>${l}</label><input class="input" data-seller="${k}" value="${esc(d.seller?.[k]||'')}"></div>`).join('')}</div></div>
 <div class="actions"><button class="btn primary" id="save-catalog">حفظ المسودة</button><button class="btn outline" id="publish-catalog">نشر مستقل</button></div><p class="text-muted">النشر يتطلب مراجعًا مختلفًا عن محرر المسودة. لا يعدّل الحفظ المحتوى المنشور.</p></div></section>`;
  if(!String(d.termsText||'').trim()){const termsNotice=document.createElement('div');termsNotice.className='notice';termsNotice.textContent='يمكن حفظ المسودة دون شروط، لكن النشر واستقبال الطلبات يظلان مغلقين حتى اعتماد الشروط.';w.querySelector('#terms')?.closest('.field')?.insertAdjacentElement('beforebegin',termsNotice)}
 document.getElementById('add-service').onclick=()=>{document.getElementById('services-edit').insertAdjacentHTML('beforeend',serviceEditor({key:'',title:'',description:'',published:false},Date.now()))};document.getElementById('add-doc').onclick=()=>document.getElementById('docs-edit').insertAdjacentHTML('beforeend',docEditor({key:'',label:'',required:true}));
  document.querySelectorAll('[data-remove]').forEach(b=>b.onclick=()=>b.closest('.editor-row').remove());document.getElementById('insert-terms-draft').onclick=()=>window.ThanarahCatalogTermsDraft?.apply(document.getElementById('terms'));document.getElementById('save-catalog').onclick=()=>saveCatalog(false);document.getElementById('publish-catalog').onclick=()=>saveCatalog(true)
 }catch(e){w.innerHTML=`<section class="panel error">تعذر تحميل الكتالوج: ${esc(e.message)}</section>`}}
 function serviceEditor(x,i){return `<div class="editor-row form-grid" style="padding:12px 0;border-bottom:1px solid var(--line)"><div class="field"><label>المفتاح</label><input class="input" data-service="key" value="${esc(x.key)}"></div><div class="field"><label>العنوان</label><input class="input" data-service="title" value="${esc(x.title)}"></div><div class="field span2"><label>الوصف</label><textarea class="textarea" data-service="description">${esc(x.description)}</textarea></div><label class="check"><input type="checkbox" data-service="published" ${x.published?'checked':''}> منشورة</label><button class="btn danger small" data-remove>حذف</button></div>`}
  function packageEditor(x){return `<article class="panel"><div class="panel-body stack"><div style="display:flex;justify-content:space-between;align-items:center"><h3>${esc(x.code)}</h3><label class="check"><input type="checkbox" data-pkg-published="${x.code}" ${x.published?'checked':''}> منشورة</label></div><div class="field"><label>وصف الباقة</label><textarea class="textarea" data-pkg="${x.code}" data-field="description">${esc(x.description||'')}</textarea></div><div class="field"><label>الخصائص، خاصية واحدة في كل سطر</label><textarea class="textarea" data-pkg="${x.code}" data-field="features">${esc((x.features||[]).join('\n'))}</textarea></div><div class="form-grid"><div class="field"><label>السعر بالهللات (مثال: 29900 = 299 ${window.ThanarahCurrency.symbolMarkup()})</label><input class="input" type="number" min="0" step="1" data-pkg="${x.code}" data-field="priceMinor" value="${esc(x.priceMinor??'')}"></div>${extraPrices.map(([field,label])=>`<div class="field"><label>${label} بالهللات</label><input class="input" type="number" min="0" step="1" data-pkg="${x.code}" data-field="${field}" value="${esc(x[field]??'')}"></div>`).join('')}<div class="field"><label>معرّف الخطة المرتبطة</label><select class="select" data-pkg="${x.code}" data-field="planId"><option value="">غير محدد</option>${(session.plans||[]).map(p=>`<option value="${esc(p._id)}" ${x.planId===p._id?'selected':''}>${esc(p.name||p.key)} · ${esc(p.status)}</option>`).join('')}</select></div></div></div></article>`}
 function docEditor(x){return `<div class="editor-row form-grid" style="padding:9px 0;border-bottom:1px solid var(--line)"><div class="field"><label>المفتاح</label><input class="input" data-doc="key" value="${esc(x.key)}"></div><div class="field"><label>الاسم الظاهر</label><input class="input" data-doc="label" value="${esc(x.label)}"></div><label class="check"><input type="checkbox" data-doc="required" ${x.required?'checked':''}> مطلوب</label><button class="btn danger small" data-remove>حذف</button></div>`}
 function catalogData(){let services=[...document.querySelectorAll('#services-edit .editor-row')].map(r=>({key:r.querySelector('[data-service=key]').value.trim(),title:r.querySelector('[data-service=title]').value.trim(),description:r.querySelector('[data-service=description]').value.trim(),published:r.querySelector('[data-service=published]').checked})).filter(x=>x.key||x.title);
  let packages=packageCodes.map(code=>{let get=f=>document.querySelector(`[data-pkg="${code}"][data-field="${f}"]`),price=get('priceMinor').value.trim();return{code,description:get('description').value,features:get('features').value.split('\n').map(s=>s.trim()).filter(Boolean),planId:get('planId').value||null,priceMinor:price?price:null,...Object.fromEntries(extraPrices.map(([field])=>[field,get(field).value.trim()||null])),published:document.querySelector(`[data-pkg-published="${code}"]`).checked}});
 let documents=[...document.querySelectorAll('#docs-edit .editor-row')].map(r=>({key:r.querySelector('[data-doc=key]').value.trim(),label:r.querySelector('[data-doc=label]').value.trim(),required:r.querySelector('[data-doc=required]').checked})).filter(x=>x.key||x.label);
  let s=Object.fromEntries([...document.querySelectorAll('[data-seller]')].map(i=>[i.dataset.seller,i.value.trim()])),sellerValues=Object.values(s),sellerProvided=sellerValues.filter(Boolean).length; if(sellerProvided&&sellerProvided!==sellerValues.length)throw Object.assign(new Error('أكمل جميع حقول سياسة البائع أو اتركها كلها فارغة.'),{code:'CATALOG_SELLER_INCOMPLETE'});return{registrationOpen:document.getElementById('reg-open').checked,ordersOpen:document.getElementById('orders-open').checked,termsText:document.getElementById('terms').value,services,packages,documents,seller:sellerProvided?s:null}}
  async function saveCatalog(publish){
   let b=document.getElementById(publish?'publish-catalog':'save-catalog'),key=(publish?'publish-catalog:':'save-catalog:')+catalogRecord.version,reason;
   if(publish){reason=operation?.key===key?operation.reason:prompt('سبب النشر المستقل:');if(reason===null)return}
   b.disabled=true;
   try{
    let data=catalogData();
    if(publish&&!data.termsText.trim()){toast('أدخل الشروط صراحة قبل النشر.',true);return}
    if(operation&&operation.key!==key)throw Object.assign(new Error('هناك عملية سابقة غير مؤكدة. أعد المحاولة بالبيانات نفسها أولًا.'),{status:503});
    if(!operation)operation={key,id:op(),reason,payload:data};else if(publish)reason=operation.reason;else data=operation.payload;
    await call(key,id=>publish?A.publishCatalog({operationId:id,version:catalogRecord.version,reason}):A.saveCatalog({operationId:id,version:catalogRecord.version,data}));
    operation=null;toast(publish?'تم نشر الكتالوج.':'تم حفظ المسودة.');await loadCatalog();
   }catch(e){
    if(e.code==='CATALOG_SELLER_INCOMPLETE'){toast(e.message,true);return}
    if(!e.status||e.status>=500){document.querySelectorAll('#workspace input,#workspace textarea,#workspace select').forEach(el=>{if(el.type==='checkbox'||el.tagName==='SELECT'){el.style.pointerEvents='none';el.tabIndex=-1;el.setAttribute('aria-disabled','true')}else{el.readOnly=true;el.setAttribute('aria-readonly','true')}});b.textContent='إعادة المحاولة بالبيانات نفسها'}
    else{operation=null;document.querySelectorAll('#workspace input,#workspace textarea,#workspace select').forEach(el=>{el.readOnly=false;el.style.pointerEvents='';el.tabIndex=0;el.removeAttribute('aria-readonly');el.removeAttribute('aria-disabled')});b.textContent=publish?'نشر مستقل':'حفظ المسودة'}
    toast(e.message||'تعذر حفظ الكتالوج.',true)
   }finally{b.disabled=false}
  }
   async function loadFinance(){let w=document.getElementById('workspace');w.innerHTML=`<section class="panel"><div class="panel-body"><h2>إدارة الفواتير ضمن الطلبات</h2><p class="text-muted">اختر طلبًا من قائمة الطلبات لإدارة مسودته. لا تتوفر عملية تعيين مدفوع؛ تتم مطابقة التحويلات من مسار مراجعة الاشتراك القائم.</p><button class="btn outline" id="to-orders">عرض الطلبات والفواتير</button><div class="notice" style="margin-top:15px">الدفع بالبطاقة وTabby وTamara غير متاح حاليًا. التحويل البنكي وإيصالاته تُدار من بوابة الاشتراكات؛ رفع الإيصال لا يفعّل اشتراكًا ولا يسجل السداد تلقائيًا.${has('subscriptions.read')?' <a href="/platform-saas/">فتح إعدادات الاشتراك والتحويل</a>.':''}</div><div class="notice" style="margin-top:10px">إنشاء المسودة لا يمثل فاتورة صادرة ولا ادعاء امتثال ضريبي. الإصدار يحتاج سياسة بائع منشورة ومراجعًا ماليًا مستقلاً واشتراكًا نشطًا.</div></div></section>`;document.getElementById('to-orders').onclick=()=>{tab='orders';layout();loadOrders()}}
  async function loadEvents(){let w=document.getElementById('workspace');w.innerHTML='<section class="panel loading"><span class="skeleton"></span></section>';try{let r=await A.adminEvents({page:eventPage});w.innerHTML=`<section class="panel"><div class="panel-head"><h2>سجل التدقيق</h2><span class="tag">${r.total||0} حدث</span></div><div class="panel-body">${(r.items||[]).map(ev=>`<div class="event"><time>${new Date(ev.at).toLocaleString('ar-SA')}</time><span><b>${esc(eventLabel(ev.action))}</b> · الطلب ${esc(ev.orderId)}${ev.reason?' · '+esc(ev.reason):''}</span></div>`).join('')||'<div class="empty">لا توجد أحداث متاحة.</div>'}<div class="actions"><button class="btn outline small" id="event-prev" ${eventPage<=1?'disabled':''}>السابق</button><span class="text-muted">صفحة ${eventPage}</span><button class="btn outline small" id="event-next" ${(r.items||[]).length<50?'disabled':''}>التالي</button></div></div></section>`;document.getElementById('event-prev').onclick=()=>{eventPage=Math.max(1,eventPage-1);loadEvents()};document.getElementById('event-next').onclick=()=>{eventPage++;loadEvents()}}catch(e){w.innerHTML=`<section class="panel error">تعذر تحميل سجل التدقيق: ${esc(e.message)} <button class="btn outline small" onclick="location.reload()">إعادة المحاولة</button></section>`}}
 init();
})();
