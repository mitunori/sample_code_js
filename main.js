/*** 定数（必要に応じて .env に移行） ***/
const GEMINI_API_KEY = ""; // ← ここに鍵を貼り付けましょう！🤗
const MODEL = "gemini-1.5-flash";

const MAIL_TO = ""; // 例: "example@yourdomain.com"
const MAIL_CC = ""; // 任意
const MAIL_BCC = ""; // 任意
const MAIL_SUBJECT = "ニュース要約";

/*** ユーティリティ ***/
function sanitize(s) {
  return String(s || "").replace(
    /[<>&"]/g,
    (m) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" }[m])
  );
}
function hostOf(u) {
  try {
    return new URL(u).host;
  } catch {
    return u;
  }
}
function setState(t) {
  $("#state").html(t || "");
}
function toast(msg) {
  const $t = $("#toast");
  $t.text(msg).fadeIn(120, () => setTimeout(() => $t.fadeOut(180), 1400));
}
function lock(btn, l, label) {
  const $b = $(btn);
  $b.prop("disabled", l).html(
    l
      ? `<span class="spinner"></span>&nbsp;${label || "処理中…"}`
      : $b.data("label")
  );
}
function jinaVariants(urlStr) {
  const u = new URL(urlStr);
  const base = u.host + u.pathname + (u.search || "");
  return [
    `https://r.jina.ai/http://${base}`,
    `https://r.jina.ai/https://${base}`,
    `https://r.jina.ai/http://www.${base}`,
    `https://r.jina.ai/https://www.${base}`,
  ];
}
async function fetchReadable(url) {
  const variants = jinaVariants(url);
  for (const v of variants) {
    try {
      const txt = await $.ajax({
        url: v,
        method: "GET",
        dataType: "text",
        timeout: 15000,
      });
      if (txt && txt.trim().length > 30) return txt.trim();
    } catch (e) {}
  }
  return "";
}
function extractTitle(text, url) {
  const lines = (text || "")
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);
  for (let i = 0; i < Math.min(8, lines.length); i++) {
    const L = lines[i];
    if (L.length >= 10 && L.length <= 120) return L;
  }
  return hostOf(url);
}

/*** Gemini（JSON指定） ***/
async function summarizeWithGemini(fullText, url) {
  const api = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${encodeURIComponent(
    GEMINI_API_KEY
  )}`;
  const payload = {
    generationConfig: { response_mime_type: "application/json" },
    contents: [
      {
        role: "user",
        parts: [
          {
            text: `以下の本文を日本語で要約し、JSONのみで返答してください。
スキーマ: {"title": string, "summary": string}
制約:
- summaryは200〜280文字
- 前置き・見出しは不要
- 事実・数字・固有名詞を優先

===URL===
${url}

===本文===
${fullText.slice(0, 16000)}`,
          },
        ],
      },
    ],
  };
  try {
    const res = await $.ajax({
      url: api,
      method: "POST",
      contentType: "application/json",
      data: JSON.stringify(payload),
    });
    const raw =
      res?.candidates?.[0]?.content?.parts?.map((p) => p.text).join("") || "";
    const obj = JSON.parse(raw);
    return {
      title: (obj.title || "").trim(),
      summary: (obj.summary || "").trim(),
    };
  } catch {
    return { title: "", summary: (fullText || "").slice(0, 260) };
  }
}

/*** HTML（メール用） ***/
function buildEmailHtml(items) {
  const rows = items
    .map(
      (it, i) => `
    <tr>
      <td style="padding:16px;border-bottom:1px solid #e5e7eb;">
        <div style="font-size:12px;color:#667085;margin-bottom:6px;">#${
          i + 1
        } ${sanitize(hostOf(it.url))}</div>
        <div style="font-size:16px;font-weight:700;margin:0 0 6px;">${sanitize(
          it.title || hostOf(it.url)
        )}</div>
        <div style="font-size:13px;line-height:1.7;color:#111827;">${sanitize(
          it.summary
        )}</div>
        <div style="margin-top:8px;"><a href="${
          it.url
        }" style="color:#2563eb;text-decoration:none;">記事URL</a></div>
      </td>
    </tr>
  `
    )
    .join("");
  const now = new Date().toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" });
  return `<!doctype html>
<html><body style="margin:0;padding:0;background:#f7fafc;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f7fafc;padding:20px 0;">
    <tr><td align="center">
      <table width="720" cellpadding="0" cellspacing="0" style="background:#ffffff;border:1px solid #e5e7eb;border-radius:12px;overflow:hidden;">
        <tr><td style="padding:16px 16px 0;">
          <div style="font-size:18px;font-weight:800;margin-bottom:4px;">ニュース要約</div>
          <div style="font-size:12px;color:#667085;margin-bottom:12px;">${sanitize(
            now
          )}</div>
        </td></tr>
        ${rows}
      </table>
    </td></tr>
  </table>
</body></html>`;
}

/*** プレーンテキスト本文（メール用） ***/
function buildPlainTextEmail(items) {
  const lines = [];
  lines.push("【ニュース要約】");
  items.forEach((it, i) => {
    lines.push("");
    lines.push(`#${i + 1} ${it.title || hostOf(it.url)}`);
    lines.push(it.summary);
    lines.push(`URL: ${it.url}`);
  });
  return lines.join("\n");
}

/*** .eml（HTML添付） ***/
function toBase64Unicode(str) {
  const utf8 = unescape(encodeURIComponent(str));
  const b64 = btoa(utf8);
  return b64.replace(/.{1,76}/g, "$&\r\n").trim();
}
function buildEmlWithHtmlAttachment(html, filename = "digest.html") {
  const boundary = "BOUNDARY-" + Math.random().toString(36).slice(2);
  const headers = [
    `Subject: ${MAIL_SUBJECT}`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    "",
  ].join("\r\n");
  const textPart = [
    `--${boundary}`,
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: 7bit",
    "",
    "本文は添付のHTMLをご確認ください。",
    "",
  ].join("\r\n");
  const htmlPart = [
    `--${boundary}`,
    `Content-Type: text/html; name="${filename}"; charset=UTF-8`,
    `Content-Disposition: attachment; filename="${filename}"`,
    "Content-Transfer-Encoding: base64",
    "",
    toBase64Unicode(html),
    "",
  ].join("\r\n");
  const end = `--${boundary}--\r\n`;
  return headers + textPart + htmlPart + end;
}

/*** パイプライン（要約→出力） ***/
async function runPipeline(urls) {
  setState("本文取得中…");
  const items = [];
  $("#results").empty();

  for (let i = 0; i < urls.length; i++) {
    const u = urls[i];
    const readable = await fetchReadable(u);
    if (!readable) {
      $("#results").append(
        `<div class="result-item"><h4>${sanitize(
          u
        )}</h4><div style="color:#b91c1c">本文取得に失敗しました</div></div>`
      );
      continue;
    }
    const titleGuess = extractTitle(readable, u);

    setState(`Gemini要約中… (${i + 1}/${urls.length})`);
    const g = await summarizeWithGemini(readable, u);
    const title = g.title || titleGuess;
    const summary = g.summary;

    items.push({ url: u, title, summary });

    // 記事ごとのプレビュー
    $("#results").append(`
      <div class="result-item">
        <h4>${sanitize(title)}</h4>
        <div style="font-size:12px;color:#4f46e5;margin-bottom:6px;">
          <a href="${u}" target="_blank" rel="noopener">${sanitize(u)}</a>
        </div>
        <div style="font-size:13px;line-height:1.7;">${sanitize(summary)}</div>
      </div>
    `);
  }
  setState("");

  // HTML生成 & プレビュー
  const html = buildEmailHtml(items);
  $("#htmlOut").val(html);
  document.getElementById("preview").srcdoc = html;

  // テキスト本文（Gmail/mailto用）
  const plain = buildPlainTextEmail(items);
  return { items, html, plain };
}

/*** クリックイベント ***/
$(function () {
  // ラベル保持（ロック/解除用）
  $("#btnPreview").data("label", $("#btnPreview").text());
  $("#btnGmail").data("label", $("#btnGmail").text());
  $("#btnMailto").data("label", $("#btnMailto").text());

  $(".clear").on("click", function () {
    $(this).closest(".row").find(".u").val("");
  });

  $("#btnPreview").on("click", async function () {
    const urls = $(".u")
      .map((i, e) => $(e).val().trim())
      .get()
      .filter(Boolean)
      .slice(0, 5);
    if (!urls.length) {
      toast("URLを入力してください");
      return;
    }
    lock(this, true, "生成中…");
    try {
      await runPipeline(urls);
    } catch (e) {
      console.error(e);
      toast("エラー（コンソール参照）");
    } finally {
      lock(this, false);
    }
  });

  // ★ 要約したテキストをそのままメール本文に自動セット（Gmail）
  $("#btnGmail").on("click", async function () {
    const urls = $(".u")
      .map((i, e) => $(e).val().trim())
      .get()
      .filter(Boolean)
      .slice(0, 5);
    if (!urls.length) {
      toast("URLを入力してください");
      return;
    }
    lock(this, true, "作成中…");
    try {
      const { plain } = await runPipeline(urls);
      const u = new URL("https://mail.google.com/mail/");
      u.searchParams.set("view", "cm");
      u.searchParams.set("fs", "1");
      if (MAIL_TO) u.searchParams.set("to", MAIL_TO);
      if (MAIL_CC) u.searchParams.set("cc", MAIL_CC);
      if (MAIL_BCC) u.searchParams.set("bcc", MAIL_BCC);
      u.searchParams.set("su", MAIL_SUBJECT);
      u.searchParams.set("body", plain); // ← 要約テキストを本文にセット
      window.open(u.toString(), "_blank", "noopener");
      toast("Gmail下書きを開きました");
    } catch (e) {
      console.error(e);
      toast("Gmail作成でエラー");
    } finally {
      lock(this, false);
    }
  });

  // ★ 要約したテキストをそのままメール本文に自動セット（既定のメールアプリ / mailto）
  $("#btnMailto").on("click", async function () {
    const urls = $(".u")
      .map((i, e) => $(e).val().trim())
      .get()
      .filter(Boolean)
      .slice(0, 5);
    if (!urls.length) {
      toast("URLを入力してください");
      return;
    }
    lock(this, true, "作成中…");
    try {
      const { plain } = await runPipeline(urls);
      let href = `mailto:${encodeURIComponent(MAIL_TO)}`;
      const params = new URLSearchParams();
      if (MAIL_CC) params.set("cc", MAIL_CC);
      if (MAIL_BCC) params.set("bcc", MAIL_BCC);
      params.set("subject", MAIL_SUBJECT);
      params.set("body", plain); // ← 要約テキストを本文にセット
      href += `?${params.toString()}`;
      // mailto は window.open より location.href の方が効く環境が多い
      window.location.href = href;
    } catch (e) {
      console.error(e);
      toast("メールアプリ作成でエラー");
    } finally {
      lock(this, false);
    }
  });

  // HTMLコピー/ダウンロード/EML
  $("#copyHtml").on("click", async function () {
    try {
      await navigator.clipboard.writeText($("#htmlOut").val());
      toast("HTMLをコピーしました");
    } catch {
      toast("コピー失敗");
    }
  });
  $("#dlHtml").on("click", function () {
    const html = $("#htmlOut").val();
    if (!html) {
      toast("先にHTML生成");
      return;
    }
    const blob = new Blob([html], { type: "text/html" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "digest.html";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  });
  $("#dlEml").on("click", function () {
    const html = $("#htmlOut").val();
    if (!html) {
      toast("先にHTML生成");
      return;
    }
    const eml = buildEmlWithHtmlAttachment(html, "digest.html");
    const blob = new Blob([eml], { type: "message/rfc822" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "digest.eml";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast("EMLをダウンロードしました");
  });
});
