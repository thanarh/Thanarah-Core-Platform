(function startDataPull() {
  'use strict';
  const api = window.ThanarahApi;
  const map = window.ThanarahPullMap;
  const $ = (id) => document.getElementById(id);
  const PREVIEW_BATCH = 300;
  const COMMIT_BATCH = 100;
  const PAGE = 50;
  const HINTS = {
    clinic: 'بعد الدخول افتح شاشة المرضى والأطباء والخدمات والأصناف.',
    store: 'بعد الدخول للوحة المتجر افتح شاشة المنتجات ثم العملاء، وكل صفحاتها.',
  };
  const STATUS = { ready: 'جاهز', duplicate: 'مكرر', invalid: 'غير صالح' };
  let datasets = [];
  let reviewed = [];
  let page = 0;
  let busy = false;
  let version = 0;

  const say = (text) => ($('message').textContent = text);
  const rows = () => datasets[Number($('dataset').value)]?.rows || [];
  const ready = () => reviewed.filter((row) => row.status === 'ready');

  function reset() {
    version += 1;
    reviewed = [];
    $('review').hidden = true;
    $('approve').checked = false;
    $('commit').disabled = true;
    say('');
  }

  function showMapping() {
    reset();
    const columns = [...new Set(rows().slice(0, 500).flatMap(Object.keys))];
    const suggested = map.suggest(columns);
    $('count').textContent = `${rows().length} سجل، ${columns.length} عمود.`;
    $('mapping').replaceChildren(
      ...map.FIELDS.map(([field, label]) => {
        const select = document.createElement('select');
        select.dataset.field = field;
        select.append(new Option('— لا ينقل —', ''), ...columns.map((c) => new Option(c, c)));
        select.value = suggested[field];
        select.onchange = reset;
        const wrap = document.createElement('label');
        wrap.append(`${label} `, select);
        return wrap;
      }),
    );
  }

  function renderPage() {
    const pages = Math.max(1, Math.ceil(reviewed.length / PAGE));
    $('page').textContent = `${page + 1} / ${pages}`;
    $('prev').disabled = page === 0;
    $('next').disabled = page >= pages - 1;
    document.querySelector('tbody').replaceChildren(
      ...reviewed.slice(page * PAGE, (page + 1) * PAGE).map((row) => {
        const tr = document.createElement('tr');
        const r = row.record;
        for (const value of [
          STATUS[row.status] || row.status, r.patientNumber, r.fullName, r.phone,
          r.nationalId, r.dateOfBirth, r.gender, row.notes.join('، '),
        ]) {
          const td = document.createElement('td');
          td.textContent = value || '';
          tr.append(td);
        }
        return tr;
      }),
    );
  }

  async function preview() {
    const mapping = {};
    document.querySelectorAll('#mapping select').forEach((s) => (mapping[s.dataset.field] = s.value));
    if (!mapping.fullName) return say('اختر عمود اسم المريض أولًا. القوائم الأخرى تُنزَّل Excel فقط.');
    reset();
    const current = version;
    const prepared = rows().map((row, index) => map.patient(row, mapping, index));
    const result = [];
    const seen = new Set();
    for (let start = 0; start < prepared.length; start += PREVIEW_BATCH) {
      say(`نفحص ${Math.min(start + PREVIEW_BATCH, prepared.length)} من ${prepared.length}…`);
      const batch = prepared.slice(start, start + PREVIEW_BATCH);
      const response = await api.previewPatientMigration(
        $('workspace').value, 'json', JSON.stringify(batch.map((p) => p.record)), true,
      );
      if (current !== version) return;
      response.rows.forEach((row, i) => {
        const source = batch[i];
        let status = row.status;
        const notes = [...source.warnings, ...(row.reason ? [row.reason] : [])];
        const number = source.record.patientNumber.toLowerCase();
        if (status === 'ready' && seen.has(number)) {
          status = 'duplicate';
          notes.push('رقم الملف مكرر في الملف');
        }
        if (status === 'ready') seen.add(number);
        // The preview returns the birth date as a timestamp; the save call takes the date only.
        if (row.data?.dateOfBirth) row.data.dateOfBirth = row.data.dateOfBirth.slice(0, 10);
        result.push({ status, data: row.data, record: source.record, notes });
      });
    }
    reviewed = result;
    page = 0;
    const n = (status) => reviewed.filter((row) => row.status === status).length;
    $('totals').textContent = `جاهز ${n('ready')} · مكرر ${n('duplicate')} · غير صالح ${n('invalid')} · من ${reviewed.length}. المكرر وغير الصالح لا يُدخلان.`;
    $('review').hidden = false;
    renderPage();
    say('');
  }

  async function commit() {
    const list = ready();
    if (!list.length || !$('approve').checked) return;
    const tenantId = $('workspace').value;
    let created = 0;
    let duplicate = 0;
    let failed = 0;
    let done = 0;
    $('commit').disabled = true;
    try {
      for (; done < list.length; done += COMMIT_BATCH) {
        say(`ندخل ${Math.min(done + COMMIT_BATCH, list.length)} من ${list.length}… لا تغلق الصفحة.`);
        const batch = list.slice(done, done + COMMIT_BATCH);
        const response = await api.commitPatientMigration(tenantId, batch.map((r) => r.data), true);
        created += response.createdCount;
        duplicate += response.skippedDuplicateCount;
        failed += response.failedCount;
        for (const item of response.results) {
          const row = batch[item.rowNumber - 1];
          row.status = item.status === 'created' ? 'تم الإدخال' : item.status === 'duplicate' ? 'duplicate' : 'تعذّر';
          if (item.reason) row.notes.push(item.reason);
        }
      }
      say(`انتهى: أُدخل ${created}، مكرر ${duplicate}، تعذّر ${failed}. احذف ملف السحب من جهازك.`);
    } catch (error) {
      say(`توقف الإدخال بعد ${created} سجل: ${error.message || 'خطأ في الاتصال'}. اضغط «راجع قبل الإدخال» ثم أعد؛ لن يتكرر ما أُدخل.`);
    }
    $('approve').checked = false;
    renderPage();
  }

  async function run(action) {
    if (busy) return;
    busy = true;
    const controls = ['workspace', 'file', 'dataset', 'preview'].map($);
    controls.concat(...document.querySelectorAll('#mapping select')).forEach((c) => (c.disabled = true));
    try {
      await action();
    } catch (error) {
      say(error.message || 'تعذّر إكمال الطلب.');
    } finally {
      document.querySelectorAll('select, #file, #preview').forEach((c) => (c.disabled = false));
      busy = false;
    }
  }

  function bind() {
    const hint = () => ($('hint').textContent = HINTS[$('kind').value]);
    $('kind').onchange = hint;
    hint();
    $('open').onclick = () => {
      let url;
      try {
        url = new URL($('url').value.trim());
      } catch {
        return say('اكتب رابطًا كاملًا يبدأ بـ https://');
      }
      if (!/^https?:$/.test(url.protocol)) return say('الرابط غير صالح.');
      window.open(url.href, '_blank', 'noopener,noreferrer');
    };
    $('file').onchange = () =>
      run(async () => {
        reset();
        $('picker').hidden = true;
        const file = $('file').files[0];
        if (!file) return;
        try {
          if (file.size > 100 * 1024 * 1024) throw new Error();
          datasets = map.parseFile(await file.text()).sort((a, b) => b.rows.length - a.rows.length);
          if (!datasets.length) throw new Error();
        } catch {
          return say('الملف غير صالح أو فارغ. استخدم الملف الذي نزّلته الأداة.');
        }
        $('dataset').replaceChildren(
          ...datasets.map((set, i) => new Option(`${set.name} (${set.rows.length})`, String(i))),
        );
        // Start on the list that looks like patients, if there is one.
        const likely = datasets.findIndex((set) => /patient/i.test(set.name));
        $('dataset').value = String(Math.max(0, likely));
        $('picker').hidden = false;
        showMapping();
      });
    $('dataset').onchange = showMapping;
    $('workspace').onchange = reset;
    $('export').onclick = () => {
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([map.csv(rows())], { type: 'text/csv;charset=utf-8' }));
      link.download = `${datasets[Number($('dataset').value)].name.replace(/[^\w-]+/g, '-')}.csv`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10000);
    };
    $('preview').onclick = () => run(preview);
    $('prev').onclick = () => { page -= 1; renderPage(); };
    $('next').onclick = () => { page += 1; renderPage(); };
    $('approve').onchange = () => ($('commit').disabled = !$('approve').checked || !ready().length);
    $('commit').onclick = () => run(commit);
  }

  async function start() {
    const gate = $('gate');
    const signIn = () => {
      const link = document.createElement('a');
      link.href = '/login/?as=staff';
      link.textContent = 'سجّل الدخول بحساب العيادة';
      gate.replaceChildren(link, ' ثم عد إلى هذه الصفحة.');
    };
    try {
      if (!(await api.restoreSession())) return signIn();
      const response = await api.listWorkspaces();
      const allowed = (response.items || []).filter((w) =>
        w.permissionCodes?.includes('tenant.patients.manage'),
      );
      if (!allowed.length) {
        gate.textContent = 'حسابك لا يملك صلاحية إدارة المرضى في أي عيادة.';
        return;
      }
      $('workspace').replaceChildren(
        ...allowed.map((w) => new Option(w.displayName || w.slug, w.tenantId)),
      );
      $('workspace-row').hidden = allowed.length < 2;
      bind();
      gate.hidden = true;
      $('content').hidden = false;
    } catch (error) {
      if (error.status === 401) return signIn();
      gate.textContent = error.message || 'تعذّر تحميل الصفحة. أعد المحاولة.';
    }
  }
  void start();
})();
