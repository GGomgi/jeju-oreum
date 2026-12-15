var parsed = null;
var fileInput = document.getElementById('file');
var runBtn = document.getElementById('run');
var info = document.getElementById('info');
var statusEl = document.getElementById('status');

function say(msg, cls) { statusEl.textContent = msg; statusEl.className = cls || ''; }

document.getElementById('ver').textContent = 'v' + chrome.runtime.getManifest().version;

document.getElementById('template').addEventListener('click', function () {
  var blob = new Blob([buildTemplateXlsx()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  var a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = '설문지_양식.xlsx';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  say('설문지_양식.xlsx 를 내려받았어요. 예시를 내 설문으로 바꿔 저장한 뒤 올려 주세요.', 'ok');
});

fileInput.addEventListener('change', async function () {
  parsed = null; runBtn.disabled = true; say('');
  var f = fileInput.files[0];
  if (!f) { info.textContent = ''; return; }
  try {
    if (/\.xlsx$/i.test(f.name)) parsed = await parseSurveyXlsx(await f.arrayBuffer());
    else parsed = parseSurveyMd(await f.text());
  } catch (e) {
    info.textContent = ''; parsed = null;
    say('파일을 읽지 못했습니다: ' + e.message, 'err'); return;
  }
  if (!parsed.questions.length) {
    info.textContent = '';
    say('질문을 찾지 못했습니다. 내려받은 엑셀 양식의 5행부터 질문을 적어 주세요.', 'err');
    parsed = null; return;
  }
  var n = parsed.questions.length;
  info.textContent = '「' + (parsed.title || '제목 없음') + '」 질문 ' + n + '개를 읽었어요.';
  runBtn.disabled = false;
});

runBtn.addEventListener('click', async function () {
  if (!parsed) return;
  var tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  var tab = tabs[0];
  if (!tab || !/^https:\/\/docs\.google\.com\/forms\/.*\/edit/.test(tab.url || '')) {
    say('구글폼 편집 화면(…/edit)을 연 탭에서 눌러 주세요.', 'err');
    return;
  }
  runBtn.disabled = true;
  say('입력 중입니다. 창을 닫지 말고 기다려 주세요…');
  try {
    var res = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: fillForm, args: [parsed] });
    var r = res[0].result;
    if (r.problems.length) {
      say(r.done + '/' + r.total + '개 입력했습니다.\n' + r.problems.join('\n'), 'err');
    } else {
      say('완료! 질문 ' + r.done + '개를 입력했습니다. 폼에서 내용을 확인해 주세요.', 'ok');
    }
  } catch (e) {
    say('실패: ' + e.message, 'err');
  }
  runBtn.disabled = false;
});
