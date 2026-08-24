// ==UserScript==
// @name         Hacker News Colored Points
// @namespace    https://github.com/AdenFlorian/userscripts
// @version      0.2.0
// @author       David "AdenFlorian" Valachovic <AdenFlorian@gmail.com>
// @description  Colore a pontuação dos posts do Hacker News para deixar óbvio quais são mais populares
// @match        https://news.ycombinator.com/*
// @run-at       document-end
// @grant        none
// @noframes
// @license      MIT
// ==/UserScript==

(function () {
    'use strict';

    // Mesma curva de cor do script original (0.1.0):
    // matiz 0->120 conforme a pontuação, mais claro e mais opaco conforme sobe.
    var HUE_MAX = 120;      // 120 pontos ou mais = verde
    var GLOW_MAX = 15;      // limite do blur em px

    function paint(el) {
        if (el.dataset.hncpDone === '1') return;

        // Texto típico: "575 points". parseInt ignora o sufixo.
        var score = parseInt(el.textContent, 10);
        if (!isFinite(score)) return;

        var hue = Math.min(score, HUE_MAX);
        var lightness = Math.min(50, (score / 10) + 35);
        var alpha = Math.min(1, (score / 200) + 0.65);
        var color = 'hsla(' + hue + ', 65%, ' + lightness + '%, ' + alpha + ')';

        // No original o blur ficava negativo abaixo de 100 pontos, o que invalida
        // a regra inteira de text-shadow. Aqui ele é limitado a >= 0.
        var blur = Math.min(GLOW_MAX, Math.max(0, (score - 100) / 80));

        el.style.color = color;
        el.style.textShadow = blur > 0 ? '0 0 ' + blur + 'px ' + color : 'none';
        el.dataset.hncpDone = '1';
    }

    function run(root) {
        (root || document).querySelectorAll('span.score').forEach(paint);
    }

    run();

    // Repinta se algo inserir novas linhas depois (scroll infinito, outros scripts).
    var host = document.getElementById('hnmain') || document.body;
    if (host && window.MutationObserver) {
        new MutationObserver(function (records) {
            for (var i = 0; i < records.length; i++) {
                for (var j = 0; j < records[i].addedNodes.length; j++) {
                    var node = records[i].addedNodes[j];
                    if (node.nodeType !== 1) continue;
                    if (node.matches && node.matches('span.score')) paint(node);
                    else run(node);
                }
            }
        }).observe(host, { childList: true, subtree: true });
    }
})();
