const assert = require('node:assert/strict');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { readFile, writeFile, stat } = require('node:fs/promises');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');
const run = promisify(execFile);
const dir = join(process.cwd(), 'generated-artifacts/thanarah-tour');
const duration = 7;

const stamp = seconds => {
  const milliseconds = Math.round(seconds * 1000);
  const hours = Math.floor(milliseconds / 3_600_000);
  const minutes = Math.floor((milliseconds % 3_600_000) / 60_000);
  const secs = Math.floor((milliseconds % 60_000) / 1000);
  const ms = milliseconds % 1000;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
};
const htmlEscape = text => String(text).replace(/[&<>"']/gu, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[char]));

async function main() {
  const slides = JSON.parse(await readFile(join(dir, 'tour-script.json'), 'utf8'));
  assert.ok(slides.length >= 25, 'The tour must cover the public site and all demo roles');
  const outroFile = 'slide-outro.jpg';
  const outroPath = join(dir, outroFile);
  const outroHtml = join(dir, 'tour-outro.html');
  await writeFile(outroHtml, `<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><style>
    *{box-sizing:border-box}body{margin:0;background:#143c35;color:#fff;font:25px/1.7 Tahoma,Arial,sans-serif}
    main{height:100vh;padding:85px 100px;display:flex;flex-direction:column;justify-content:center;
    background:radial-gradient(ellipse at 15% 20%,#315d4c,#143c35 58%);border-bottom:12px solid #d4a756}
    .brand{color:#e1bf7c;font-size:22px;font-weight:bold}h1{font-size:54px;line-height:1.2;margin:20px 0}
    p{max-width:1050px;color:#e3ece6}.note{margin-top:34px;padding:18px 22px;border:1px solid #72887b;border-radius:12px;color:#e4d4aa;font-size:20px}
  </style><main><span class="brand">ثنارة · جولة عملية بالنظام</span>
  <h1>تجربة تطوير متكاملة، وحدود واضحة</h1>
  <p>لوحات العميل والعيادة والإدارة وصفحات الأدوار تعمل ببيانات تطوير اصطناعية وصلاحيات منفصلة.</p>
  <p class="note">ليست نسخة تشغيل طبي أو تجاري. الذكاء الاصطناعي الحي، WhatsApp وOTP، الدفع، والربط الخارجي غير مفعّلة.</p></main></html>`);
  await run(process.env.CHROMIUM_PATH || '/repl/tools/bin/chromium', [
    '--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
    '--force-device-scale-factor=1', '--window-size=1280,720',
    `--screenshot=${outroPath}`, '--virtual-time-budget=1200',
    pathToFileURL(outroHtml).href,
  ], { maxBuffer: 2 * 1024 * 1024, timeout: 30_000 });
  assert.ok((await stat(outroPath)).size > 3000, 'Closing chapter card must render');
  slides.push({
    file: outroFile, title: 'حدود النسخة الحالية',
    text: 'البيانات اصطناعية، والخدمات الخارجية غير المفعّلة ليست جزءًا من تشغيل حقيقي.',
    chapter: 'الخلاصة', route: 'الخاتمة',
  });
  const output = join(dir, 'thanarah-product-tour.mp4');
  const inputs = [];
  const filters = [];
  const labels = [];
  slides.forEach((slide, index) => {
    inputs.push('-loop', '1', '-framerate', '25', '-t', String(duration),
      '-i', join(dir, slide.file));
    const inLabel = `[${index}:v]`;
    const outLabel = `[v${index}]`;
    filters.push(
      `${inLabel}scale=1280:720:force_original_aspect_ratio=increase,` +
      `crop=1280:720,setsar=1,` +
      `zoompan=z='min(1+on/10000,1.04)':x='iw/2-(iw/zoom/2)':` +
      `y='ih/2-(ih/zoom/2)':d=1:s=1280x720:fps=25,` +
      `trim=duration=${duration},setpts=PTS-STARTPTS,` +
      `fade=t=in:st=0:d=0.25,fade=t=out:st=${duration - 0.25}:d=0.25,` +
      `format=yuv420p${outLabel}`,
    );
    labels.push(outLabel);
  });
  filters.push(`${labels.join('')}concat=n=${slides.length}:v=1:a=0[outv]`);
  await run('ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-y', '-filter_complex_threads', '2',
    ...inputs,
    '-filter_complex', filters.join(';'),
    '-map', '[outv]', '-an', '-c:v', 'libx264', '-preset', 'veryfast',
    '-crf', '23', '-r', '25', '-pix_fmt', 'yuv420p', '-movflags', '+faststart',
    output,
  ], { maxBuffer: 8 * 1024 * 1024, timeout: 300_000 });

  let srt = '';
  let html = `<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>دليل جولة ثنارة</title><style>body{font:18px/1.8 Tahoma,Arial,sans-serif;max-width:920px;margin:36px auto;padding:0 20px;color:#193b32;background:#f6f6f0}h1{font-size:36px}h2{margin-top:36px;border-bottom:2px solid #d4a756;padding-bottom:6px}.scene{background:white;border:1px solid #d7ded6;border-radius:12px;padding:14px 18px;margin:12px 0}.time{color:#80653e;font-weight:bold}small{color:#66756c}</style><h1>جولة عملية داخل نظام ثنارة</h1><p>فيديو مسجل من الواجهات الفعلية باستخدام بيانات تطوير اصطناعية. كل فصل يعرض صلاحيات الدور وشاشاته. لا توجد بيانات مرضى حقيقية.</p>`;
  let lastChapter = '';
  slides.forEach((slide, index) => {
    const start = index * duration;
    srt += `${index + 1}\n${stamp(start)} --> ${stamp(start + duration)}\n${slide.chapter} — ${slide.title}\n${slide.text}\n\n`;
    if (slide.chapter !== lastChapter) {
      html += `<h2>${htmlEscape(slide.chapter)}</h2>`;
      lastChapter = slide.chapter;
    }
    html += `<article class="scene"><span class="time">${stamp(start).slice(0, 8)}</span> · <strong>${htmlEscape(slide.title)}</strong><br>${htmlEscape(slide.text)}<br><small>${htmlEscape(slide.route)}</small></article>`;
  });
  html += '<h2>حدود النسخة</h2><p>AI حي وWhatsApp وOTP والدفع والتكامل مع المختبرات والتأمين الخارجي غير مفعّلة. بيانات العيادة والمرضى المعروضة اصطناعية للتطوير.</p>';
  await writeFile(join(dir, 'thanarah-product-tour.srt'), srt);
  await writeFile(join(dir, 'thanarah-product-tour-guide.html'), html);
  const probe = await run('ffprobe', [
    '-v', 'error', '-show_entries', 'format=duration,size',
    '-show_entries', 'stream=codec_name,width,height,avg_frame_rate,pix_fmt',
    '-of', 'json', output,
  ]);
  const metadata = JSON.parse(probe.stdout);
  const video = metadata.streams.find(stream => stream.codec_type === 'video' || stream.width);
  assert.equal(video.codec_name, 'h264');
  assert.equal(video.width, 1280);
  assert.equal(video.height, 720);
  assert.ok(Number(metadata.format.duration) >= slides.length * duration - 1);
  const info = await stat(output);
  console.log(JSON.stringify({
    video: 'generated-artifacts/thanarah-tour/thanarah-product-tour.mp4',
    guide: 'generated-artifacts/thanarah-tour/thanarah-product-tour-guide.html',
    captions: 'generated-artifacts/thanarah-tour/thanarah-product-tour.srt',
    slides: slides.length,
    durationSeconds: Number(metadata.format.duration).toFixed(1),
    sizeBytes: info.size,
    codec: video.codec_name,
    resolution: `${video.width}x${video.height}`,
  }));
}

main().catch(error => {
  console.error(JSON.stringify({ renderFailed: true, reason: error.message }));
  process.exitCode = 1;
});
