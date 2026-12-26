const status = document.getElementById('status');

async function inPage(options) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    world: 'MAIN',
    ...options,
  });
  return result;
}

const summary = () => inPage({ func: () => window.__thanarahPull?.summary() ?? null });
const describe = (s) =>
  s ? `يعمل: ${s.lists} قوائم، ${s.rows} سجل.` : 'لم يبدأ السحب في هذه الصفحة.';
const fail = () => {
  status.textContent = 'تعذر الوصول لهذه الصفحة. افتح نظامك القديم ثم أعد المحاولة.';
};

document.getElementById('start').onclick = async () => {
  try {
    await inPage({ files: ['hook.js'] });
    status.textContent = describe(await summary());
  } catch {
    fail();
  }
};

document.getElementById('save').onclick = async () => {
  try {
    const rows = await inPage({
      func: () => {
        const data = window.__thanarahPull?.file();
        if (!data?.datasets.length) return 0;
        const link = document.createElement('a');
        link.href = URL.createObjectURL(
          new Blob([JSON.stringify(data)], { type: 'application/json' }),
        );
        link.download = 'thanarah-pull.json';
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 10000);
        return window.__thanarahPull.summary().rows;
      },
    });
    status.textContent = rows
      ? `نزل الملف (${rows} سجل). ارفعه في صفحة سحب البيانات بثنارة ثم احذفه من جهازك.`
      : 'لا توجد بيانات بعد. اضغط «ابدأ» ثم افتح الشاشات.';
  } catch {
    fail();
  }
};

document.getElementById('structure').onclick = async () => {
  try {
    const lists = await inPage({
      func: () => {
        const data = window.__thanarahPull?.structure();
        if (!data?.datasets.length) return 0;
        const link = document.createElement('a');
        link.href = URL.createObjectURL(
          new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
        );
        link.download = 'thanarah-structure.json';
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 10000);
        return data.datasets.length;
      },
    });
    status.textContent = lists
      ? `نزل وصف النظام (${lists} قوائم): أسماء الحقول فقط. افتحه وتأكد ثم أرسله لفريق ثنارة.`
      : 'لم تُقرأ قوائم بعد. اضغط «ابدأ» ثم افتح الشاشات. إن بقي العدد صفرًا فأبلغنا.';
  } catch {
    fail();
  }
};

summary().then((s) => (status.textContent = describe(s)), () => {});
