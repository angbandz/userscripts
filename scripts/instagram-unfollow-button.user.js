// ==UserScript==
// @name         Instagram - Botão para deixar de seguir em massa
// @namespace    mindserv.instagram.unfollow
// @version      1.1.0
// @description  Adiciona um painel com botão para deixar de seguir contas na tela de Following/Seguindo do Instagram, com modo contínuo.
// @author       Leonardo + ChatGPT
// @match        https://www.instagram.com/*
// @run-at       document-idle
// @grant        none
// ==/UserScript==

(() => {
  'use strict';

  const CFG = {
    // 0 = contínuo/indefinido até clicar em Parar.
    maxPerRun: 0,

    delayAfterFollowingClick: 900,
    delayAfterConfirmClick: 3500,
    delayAfterScroll: 1400,

    // A cada X unfollows, faz uma pausa maior.
    cooldownEvery: 50,
    cooldownMs: 60000,

    // Quando não encontrar botões visíveis, não encerra: rola, espera e tenta de novo.
    emptyRoundsBeforeLongWait: 8,
    longWaitWhenEmptyMs: 15000,

    // De tempos em tempos, força scroll para baixo mesmo que a lista esteja estranha.
    nudgeScrollEveryMs: 30000,
  };

  let running = false;
  let paused = false;
  let stopped = false;
  let totalUnfollowed = 0;
  let lastStatus = 'Pronto. Abra sua lista de Seguindo/Following.';
  let lastScrollNudgeAt = 0;

  const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

  const normalize = (s) => (s || '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

  const visible = (el) => {
    if (!el) return false;
    const rect = el.getBoundingClientRect();
    const style = window.getComputedStyle(el);
    return (
      rect.width > 0 &&
      rect.height > 0 &&
      style.visibility !== 'hidden' &&
      style.display !== 'none' &&
      !el.disabled
    );
  };

  const followingTexts = new Set([
    'following',
    'requested',
    'seguindo',
    'solicitado',
    'solicitada',
  ]);

  const confirmTexts = new Set([
    'unfollow',
    'deixar de seguir',
    'cancel request',
    'cancelar solicitação',
    'cancelar pedido',
  ]);

  function formatLimit() {
    return CFG.maxPerRun === 0 ? 'contínuo' : String(CFG.maxPerRun);
  }

  function setStatus(text) {
    lastStatus = text;
    const status = document.querySelector('#ig-unfollow-status');
    if (status) status.textContent = text;
  }

  function setCounter() {
    const counter = document.querySelector('#ig-unfollow-counter');
    if (counter) counter.textContent = String(totalUnfollowed);
  }

  function getDialog() {
    return document.querySelector('div[role="dialog"]') || null;
  }

  function getSearchScope() {
    return getDialog() || document.body;
  }

  function getScrollableContainer() {
    const dialog = getDialog();
    const root = dialog || document.body;

    const candidates = [...root.querySelectorAll('div, main, section')]
      .filter(el => {
        const style = window.getComputedStyle(el);
        return (
          el.scrollHeight > el.clientHeight + 80 &&
          ['auto', 'scroll'].includes(style.overflowY)
        );
      })
      .sort((a, b) => (b.scrollHeight - b.clientHeight) - (a.scrollHeight - a.clientHeight));

    return candidates[0] || document.scrollingElement || document.documentElement;
  }

  function scrollByAmount(multiplier = 0.9) {
    const scroller = getScrollableContainer();

    if (scroller === document.scrollingElement || scroller === document.documentElement) {
      window.scrollBy(0, Math.floor(window.innerHeight * multiplier));
    } else {
      scroller.scrollTop += Math.floor(scroller.clientHeight * multiplier);
    }
  }

  async function scrollFollowingList(multiplier = 0.9) {
    scrollByAmount(multiplier);
    lastScrollNudgeAt = Date.now();
    await sleep(CFG.delayAfterScroll);
  }

  async function periodicScrollNudge() {
    if (Date.now() - lastScrollNudgeAt < CFG.nudgeScrollEveryMs) return;
    setStatus('Forçando rolagem preventiva para carregar mais perfis...');
    await scrollFollowingList(0.65);
  }

  function findFollowingButton() {
    const scope = getSearchScope();

    const buttons = [...scope.querySelectorAll('button')]
      .filter(visible)
      .filter(btn => {
        const txt = normalize(btn.innerText || btn.textContent);
        return followingTexts.has(txt);
      });

    return buttons[0] || null;
  }

  function findConfirmButton() {
    const buttons = [...document.querySelectorAll('button')]
      .filter(visible)
      .filter(btn => {
        const txt = normalize(btn.innerText || btn.textContent);
        return confirmTexts.has(txt);
      });

    const inDialog = buttons.find(btn => btn.closest('div[role="dialog"]'));
    return inDialog || buttons[0] || null;
  }

  async function waitWhilePaused() {
    while (paused && !stopped) {
      setStatus('Pausado.');
      await sleep(500);
    }
  }

  async function cooldownIfNeeded(actionsThisRun) {
    if (!CFG.cooldownEvery || actionsThisRun === 0) return;
    if (actionsThisRun % CFG.cooldownEvery !== 0) return;

    const seconds = Math.round(CFG.cooldownMs / 1000);
    setStatus(`Pausa preventiva de ${seconds}s após ${actionsThisRun} unfollows nesta execução.`);

    const end = Date.now() + CFG.cooldownMs;
    while (!stopped && Date.now() < end) {
      await waitWhilePaused();
      await sleep(1000);
    }
  }

  function shouldContinue(actionsThisRun) {
    if (stopped) return false;
    if (CFG.maxPerRun === 0) return true;
    return actionsThisRun < CFG.maxPerRun;
  }

  async function runUnfollow() {
    if (running) return;

    running = true;
    paused = false;
    stopped = false;

    setStatus('Iniciando modo contínuo...');
    setCounter();

    let actionsThisRun = 0;
    let emptyRounds = 0;

    try {
      while (shouldContinue(actionsThisRun)) {
        await waitWhilePaused();
        if (stopped) break;

        await periodicScrollNudge();

        const btn = findFollowingButton();

        if (!btn) {
          emptyRounds += 1;

          if (emptyRounds >= CFG.emptyRoundsBeforeLongWait) {
            setStatus(`Sem botões visíveis há ${emptyRounds} tentativas. Vou esperar e continuar tentando; não vou encerrar sozinho.`);
            await scrollFollowingList(1.2);
            await sleep(CFG.longWaitWhenEmptyMs);
            emptyRounds = 0;
          } else {
            setStatus(`Nenhum botão "Seguindo/Following" visível. Rolando e continuando... (${emptyRounds}/${CFG.emptyRoundsBeforeLongWait})`);
            await scrollFollowingList(0.95);
          }

          continue;
        }

        emptyRounds = 0;

        btn.scrollIntoView({ behavior: 'smooth', block: 'center' });
        await sleep(400);

        setStatus('Clicando em Seguindo/Following...');
        btn.click();

        await sleep(CFG.delayAfterFollowingClick);

        const confirm = findConfirmButton();

        if (!confirm) {
          setStatus('Não encontrei o botão de confirmação. Vou rolar e continuar tentando.');
          await sleep(1000);
          await scrollFollowingList(0.5);
          continue;
        }

        setStatus('Confirmando deixar de seguir...');
        confirm.click();

        totalUnfollowed += 1;
        actionsThisRun += 1;
        setCounter();

        setStatus(`Feito: ${totalUnfollowed}. Nesta execução: ${actionsThisRun}/${formatLimit()}.`);
        await sleep(CFG.delayAfterConfirmClick);
        await cooldownIfNeeded(actionsThisRun);
      }

      if (!stopped && CFG.maxPerRun !== 0 && actionsThisRun >= CFG.maxPerRun) {
        setStatus(`Limite da rodada atingido (${CFG.maxPerRun}). Clique em Começar para rodar novamente.`);
      }
    } catch (err) {
      console.error('[IG Unfollow]', err);
      setStatus(`Erro: ${err.message || err}`);
    } finally {
      running = false;
      paused = false;
      stopped = false;
    }
  }

  function stopRun() {
    stopped = true;
    paused = false;
    setStatus('Parando...');
  }

  function togglePause() {
    if (!running) return;
    paused = !paused;
    setStatus(paused ? 'Pausado.' : 'Retomando...');
  }

  function makeButton(text, bg, onClick) {
    const btn = document.createElement('button');
    btn.textContent = text;
    btn.type = 'button';
    btn.style.cssText = `
      border: 0;
      border-radius: 10px;
      padding: 8px 10px;
      color: white;
      background: ${bg};
      cursor: pointer;
      font-weight: 700;
      font-size: 12px;
      margin: 3px;
    `;
    btn.addEventListener('click', onClick);
    return btn;
  }

  function injectPanel() {
    if (document.querySelector('#ig-unfollow-panel')) return;

    const panel = document.createElement('div');
    panel.id = 'ig-unfollow-panel';
    panel.style.cssText = `
      position: fixed;
      right: 14px;
      bottom: 14px;
      z-index: 2147483647;
      width: 310px;
      background: rgba(18, 18, 18, 0.94);
      color: white;
      border: 1px solid rgba(255,255,255,0.18);
      border-radius: 16px;
      padding: 12px;
      font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      box-shadow: 0 12px 34px rgba(0,0,0,0.45);
    `;

    const title = document.createElement('div');
    title.textContent = 'Instagram Unfollow';
    title.style.cssText = `
      font-size: 14px;
      font-weight: 800;
      margin-bottom: 6px;
    `;

    const info = document.createElement('div');
    info.innerHTML = `
      <div style="font-size:12px; opacity:.85; line-height:1.35;">
        Abra seu perfil → clique em <b>Seguindo</b> → modo contínuo até clicar em <b>Parar</b>.
      </div>
      <div style="font-size:12px; margin-top:6px;">
        Total nesta aba: <b id="ig-unfollow-counter">0</b>
      </div>
      <div id="ig-unfollow-status" style="font-size:11px; opacity:.78; margin-top:6px; min-height:42px; line-height:1.35;">
        ${lastStatus}
      </div>
    `;

    const controls = document.createElement('div');
    controls.style.cssText = 'margin-top:8px; display:flex; flex-wrap:wrap; gap:4px;';

    controls.appendChild(makeButton('Começar contínuo', '#d62976', runUnfollow));
    controls.appendChild(makeButton('Pausar/Retomar', '#5851db', togglePause));
    controls.appendChild(makeButton('Parar', '#555', stopRun));

    const small = document.createElement('div');
    small.style.cssText = 'font-size:10px; opacity:.65; margin-top:8px; line-height:1.3;';
    small.textContent = `Modo: ${formatLimit()}. Delay: ${CFG.delayAfterConfirmClick / 1000}s. Pausa: ${Math.round(CFG.cooldownMs / 1000)}s a cada ${CFG.cooldownEvery}.`;

    panel.appendChild(title);
    panel.appendChild(info);
    panel.appendChild(controls);
    panel.appendChild(small);

    document.body.appendChild(panel);
  }

  function boot() {
    injectPanel();

    const observer = new MutationObserver(() => {
      injectPanel();
    });

    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
