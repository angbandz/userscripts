// ==UserScript==
// @name         Leitor pessoal: buscar pelo navegador
// @namespace    pessoal.mindserv.org
// @version      1.2.1
// @description  Quando um site barra o servidor de rss.mindserv.org, o seu navegador busca a página ou o feed (como você mesmo faria) e entrega ao leitor. Também captura a página aberta numa aba («Abrir e capturar») e guarda qualquer página em «Ler depois» (menu do Violentmonkey ou Alt+Shift+L).
// @match        https://rss.mindserv.org/*
// @match        *://*/*
// @grant        GM_xmlhttpRequest
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_deleteValue
// @grant        GM_listValues
// @grant        GM_addValueChangeListener
// @grant        GM_openInTab
// @grant        GM_registerMenuCommand
// @connect      *
// @run-at       document-start
// @noframes
// @updateURL    https://raw.githubusercontent.com/angbandz/userscripts/main/scripts/pessoal-leitor-navegador.user.js
// @downloadURL  https://raw.githubusercontent.com/angbandz/userscripts/main/scripts/pessoal-leitor-navegador.user.js
// ==/UserScript==
(function () {
  "use strict";
  var VERSAO = "1.2.1";
  var SITE = "rss.mindserv.org";
  var LIMITE = 5 * 1024 * 1024;

  // Só internet pública: nada do homelab, da rede local, de IP literal ou de porta estranha. O servidor já confere
  // os endereços, mas este script roda no seu navegador, com acesso à sua rede: confere de novo.
  function permitido(endereco) {
    var u;
    try { u = new URL(endereco); } catch (e) { return false; }
    if (u.protocol !== "https:" && u.protocol !== "http:") return false;
    if (u.username || u.password) return false;
    if (u.port && u.port !== "80" && u.port !== "443") return false;
    var h = u.hostname.toLowerCase().replace(/\.$/, "");
    if (!h || h === "localhost" || h.indexOf(".") < 0) return false;
    if (/^\d+\.\d+\.\d+\.\d+$/.test(h) || h.indexOf(":") >= 0 || h.charAt(0) === "[") return false;
    if (h === "mindserv.org" || /\.mindserv\.org$/.test(h)) return false;
    if (/\.(local|lan|internal|home|localdomain|localhost|ts\.net|home\.arpa)$/.test(h)) return false;
    return true;
  }

  function emitir(nome, dados) {
    document.dispatchEvent(new CustomEvent(nome, { detail: JSON.stringify(dados) }));
  }

  // ------------------------------------------------------------ no leitor
  if (location.hostname === SITE) {
    // no document-start o <html> pode ainda não existir: marca assim que existir (e de novo no DOMContentLoaded)
    var marcar = function () {
      if (document.documentElement) document.documentElement.dataset.leitorNavegador = VERSAO;
      else setTimeout(marcar, 5);
    };
    marcar();
    document.addEventListener("DOMContentLoaded", marcar);

    document.addEventListener("leitor:pedido", function (ev) {
      var p; try { p = JSON.parse(ev.detail); } catch (e) { return; }
      if (!permitido(p.url)) { emitir("leitor:resposta", { n: p.n, ok: false, erro: "endereço recusado pelo userscript" }); return; }
      GM_xmlhttpRequest({
        method: "GET", url: p.url, anonymous: !p.cookies, timeout: 30000, responseType: "text",
        headers: { "Accept": "text/html,application/xhtml+xml,application/rss+xml,application/atom+xml,application/xml;q=0.9,*/*;q=0.8" },
        onload: function (r) {
          var final = r.finalUrl || p.url;
          if (!permitido(final)) { emitir("leitor:resposta", { n: p.n, ok: false, erro: "o site redirecionou para um endereço recusado" }); return; }
          if (r.status >= 400) { emitir("leitor:resposta", { n: p.n, ok: false, status: r.status, erro: "o site respondeu " + r.status + " também ao navegador" }); return; }
          var t = String(r.responseText || "");
          emitir("leitor:resposta", { n: p.n, ok: true, status: r.status, finalUrl: final, texto: t.length > LIMITE ? t.slice(0, LIMITE) : t });
        },
        onerror: function () { emitir("leitor:resposta", { n: p.n, ok: false, erro: "falha de rede no navegador" }); },
        ontimeout: function () { emitir("leitor:resposta", { n: p.n, ok: false, erro: "o site demorou demais" }); }
      });
    });

    // «Abrir e capturar»: abre o original numa aba marcada; a captura volta por GM_setValue
    document.addEventListener("leitor:capturar", function (ev) {
      var p; try { p = JSON.parse(ev.detail); } catch (e) { return; }
      if (!permitido(p.url)) return;
      var nonce = Math.random().toString(36).slice(2) + Date.now().toString(36);
      var u = new URL(p.url);
      GM_setValue("captura:" + nonce, { id: p.id, host: u.hostname, t: Date.now() });
      u.hash = "leitor-captura-" + nonce;
      GM_openInTab(u.href, { active: true, insert: true });
    });
    function entregar(v) {
      if (!v || !v.html || Date.now() - (v.t || 0) > 30 * 60 * 1000) return;
      emitir("leitor:capturado", v);
    }
    document.addEventListener("leitor:capturado-ok", function (ev) {
      var p; try { p = JSON.parse(ev.detail); } catch (e) { return; }
      var v = GM_getValue("capturado");
      if (v && v.nonce === p.nonce) GM_deleteValue("capturado");
    });
    GM_addValueChangeListener("capturado", function (nome, antigo, novo, remoto) { if (remoto) entregar(novo); });
    window.addEventListener("DOMContentLoaded", function () { setTimeout(function () { entregar(GM_getValue("capturado")); }, 800); });

    // «Ler depois»: só a página /leitor/ler-depois entrega o que ficou guardado (uma aba só, sem pedido em dobro)
    if (location.pathname === "/leitor/ler-depois") {
      document.addEventListener("leitor:ler-depois-feito", function (ev) {
        var p; try { p = JSON.parse(ev.detail); } catch (e) { return; }
        GM_deleteValue("lerdepois:" + p.nonce);  // só sai da fila com resposta do servidor (repetir é inofensivo)
        GM_setValue("lerdepois-ok:" + p.nonce, { ok: !!p.ok, erro: p.erro || "", titulo: p.titulo || "", t: Date.now() });
      });
      window.addEventListener("DOMContentLoaded", function () {
        setTimeout(function () {
          GM_listValues().forEach(function (k) {
            var v = GM_getValue(k);
            if (k.indexOf("lerdepois-ok:") === 0 && (!v || Date.now() - (v.t || 0) > 60 * 60 * 1000)) GM_deleteValue(k);
            if (k.indexOf("lerdepois:") !== 0) return;
            if (!v || !v.url || Date.now() - (v.t || 0) > 24 * 60 * 60 * 1000) { GM_deleteValue(k); return; }
            emitir("leitor:ler-depois", { nonce: k.slice(10), url: v.url, titulo: v.titulo, html: v.html });
          });
        }, 500);
      });
    }
    return;
  }

  // ------------------------------------------------------------ em qualquer página: «Ler depois»
  function aviso(texto, ruim) {
    var a = document.getElementById("leitor-ler-depois");
    if (!a) {
      a = document.createElement("div");
      a.id = "leitor-ler-depois";
      a.setAttribute("role", "status");
      a.setAttribute("style", "position:fixed;right:16px;bottom:16px;z-index:2147483647;max-width:min(420px,calc(100vw - 32px));" +
        "font:600 15px/1.35 system-ui,sans-serif;padding:12px 16px;border-radius:12px;color:#fff;box-shadow:0 6px 24px rgba(0,0,0,.3)");
      (document.body || document.documentElement).appendChild(a);
    }
    a.style.background = ruim ? "#8a2b2b" : "#1d5e6b";
    a.textContent = texto;
    clearTimeout(a._fim);
    a._fim = setTimeout(function () { a.remove(); }, ruim ? 12000 : 5000);
  }
  var ultimo = 0;
  function lerDepois() {
    if (Date.now() - ultimo < 10000) return;  // um envio por vez
    ultimo = Date.now();
    if (!permitido(location.href)) { aviso("Esta página não pode ir para a Leitura (endereço local ou do homelab).", true); return; }
    var nonce = Math.random().toString(36).slice(2) + Date.now().toString(36);
    var html = document.documentElement.outerHTML;
    GM_setValue("lerdepois:" + nonce, { url: location.href.split("#")[0], titulo: document.title,
      html: html.length > LIMITE ? html.slice(0, LIMITE) : html, t: Date.now() });
    aviso("Mandando para Ler depois…");
    var aba = GM_openInTab("https://" + SITE + "/leitor/ler-depois#receber", { active: false, insert: true });
    var feito = false;
    GM_addValueChangeListener("lerdepois-ok:" + nonce, function (nome, antigo, v) {
      if (!v || feito) return;
      feito = true;
      GM_deleteValue(nome);
      if (v.ok) { try { aba.close(); } catch (e) { /* a aba fica */ } }
      aviso(v.ok ? "Guardado em Ler depois" + (v.titulo ? ": " + v.titulo : "") + "." + (v.erro ? " Sem o texto completo: " + v.erro + "." : "")
                 : "Não guardei: " + (v.erro || "erro") + ".", !v.ok);
    });
    setTimeout(function () {
      if (!feito) aviso("Sem confirmação ainda: veja a aba de " + SITE + " que ficou aberta (pode pedir para entrar). A página fica guardada no navegador por um dia.", true);
    }, 25000);
  }
  if (window.top === window && permitido(location.href)) {
    GM_registerMenuCommand("Ler depois na Leitura", lerDepois);
    document.addEventListener("keydown", function (ev) {
      // só a tecla de verdade: a página não pode disparar o envio com um evento sintético
      if (ev.isTrusted && ev.altKey && ev.shiftKey && !ev.ctrlKey && !ev.metaKey && ev.code === "KeyL") { ev.preventDefault(); lerDepois(); }
    }, true);
  }

  // ------------------------------------------------------------ na aba do original
  var m = /leitor-captura-([a-z0-9]+)/.exec(location.hash);
  if (!m) return;
  var nonce = m[1];
  var pend = GM_getValue("captura:" + nonce);
  if (!pend || Date.now() - pend.t > 30 * 60 * 1000) return;
  var h = location.hostname, base = pend.host.replace(/^www\./, "");
  if (!(h === pend.host || h.slice(-base.length - 1) === "." + base || h === base)) return;

  function botao() {
    if (document.getElementById("leitor-captura")) return;
    var b = document.createElement("button");
    b.id = "leitor-captura";
    b.type = "button";
    b.textContent = "Mandar para a Leitura";
    b.setAttribute("style", "position:fixed;right:16px;bottom:16px;z-index:2147483647;font:600 15px/1 system-ui,sans-serif;" +
      "padding:12px 16px;border-radius:999px;border:0;background:#1d5e6b;color:#fff;box-shadow:0 6px 24px rgba(0,0,0,.3);cursor:pointer");
    b.addEventListener("click", function () {
      var html = document.documentElement.outerHTML;
      GM_setValue("capturado", { nonce: nonce, id: pend.id, url: location.href.split("#")[0], html: html.length > LIMITE ? html.slice(0, LIMITE) : html, t: Date.now() });
      GM_deleteValue("captura:" + nonce);
      b.textContent = "Enviado à Leitura. Pode fechar esta aba.";
      b.disabled = true;
      b.style.background = "#1f5c4a";
    });
    (document.body || document.documentElement).appendChild(b);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", botao); else botao();
})();
