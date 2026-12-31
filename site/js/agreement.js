/*
  The first-visit agreement: a short notice that the site is a draft built
  from public data, not to be used for any purpose yet, with an "I agree"
  button. The visitor clicks "I agree" to continue.

  Where the answer is kept: only in this browser, in localStorage under the
  key "wdh-agreement", with the value HubDraft.AGREEMENT_VERSION (js/draft.js).
  The box shows again only when that version changes. If the browser does
  not allow localStorage (some private modes and locked-down settings), the
  box shows on each visit. Nothing is sent anywhere and nothing is tracked:
  this file makes no network request.

  How it behaves: a real modal dialog (the browser's own <dialog>, opened
  with showModal, so the page behind is inert and cannot be clicked, read
  by a screen reader or reached with the keyboard). It is labelled by its
  heading. Focus moves to "I agree" and stays inside the box: Tab and
  Shift+Tab cycle inside it. Escape does nothing, because the only way out
  is to agree. After "I agree", focus returns to where it was.

  Loaded last on every page that has the box: index.html, report.html,
  drawdown/index.html and packet/packet.html, each with css/agreement.css.
  Each page also has a <noscript> notice for visitors without JavaScript.

  window.HubAgreement.show() opens the box again on request (for example
  from a "Read the draft notice again" link). The wording below goes with
  AGREEMENT_VERSION: change both together.

  Owner: survey-packet. Tested by tests/ui/test_agreement.py.
*/
"use strict";

(function () {
  var KEY = "wdh-agreement";
  // If draft.js did not load, there is no version to compare with, so the
  // box shows on every visit and nothing is saved.
  var VERSION = window.HubDraft && window.HubDraft.AGREEMENT_VERSION;

  // The wording of the box. scripts/ui_check.py clicks the button by its
  // name, so the button's text must stay exactly "I agree".
  var WORDS = {
    kicker: "Draft",
    title: "This site is a draft",
    lines: [
      "The Missouri Water Data Hub is built from public data. It is still being built and checked.",
      "It is not to be used for any purpose yet. That includes its maps, numbers, site surveys and drawdown results.",
    ],
    note: 'To continue, click "I agree". Your answer is kept only in this browser and is not sent anywhere.',
    button: "I agree",
  };

  // What can take focus inside the box (only the button today; kept general
  // so a link added later is part of the Tab cycle).
  var FOCUSABLE = "a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex='-1'])";

  var box = null;        // the open <dialog>, or null
  var before = null;     // what had focus before the box opened
  var madeInert = [];    // page parts this file made inert (only without showModal)
  var watcher = null;    // keeps parts added later inert (only without showModal)

  /* ---- Storage: read and write the one key, never failing ---- */

  // Reading or writing localStorage can throw (blocked storage, private
  // modes, a full disk). Either way the answer is simply "not saved".
  function savedVersion() {
    try {
      return window.localStorage.getItem(KEY);
    } catch (error) {
      return null;
    }
  }

  function saveVersion() {
    if (!VERSION) return;
    try {
      window.localStorage.setItem(KEY, VERSION);
    } catch (error) {
      // Not saved: the box will show again on the next visit, as intended.
    }
  }

  function isAgreed() {
    return Boolean(VERSION) && savedVersion() === VERSION;
  }

  /* ---- Building the box ---- */

  function element(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function build() {
    var dialog = element("dialog", "agree-dialog");
    dialog.id = "agree-dialog";
    // <dialog> already has the dialog role; saying it outright helps older
    // screen readers. aria-modal tells them the page behind is out of reach.
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    dialog.setAttribute("aria-labelledby", "agree-title");
    dialog.setAttribute("aria-describedby", "agree-text");
    // Newer browsers: Escape and clicks outside never close it.
    dialog.setAttribute("closedby", "none");

    var frame = element("div", "agree-frame");
    frame.appendChild(element("p", "agree-kicker", WORDS.kicker));
    var title = element("h2", "agree-title", WORDS.title);
    title.id = "agree-title";
    frame.appendChild(title);

    var text = element("div", "agree-text");
    text.id = "agree-text";
    WORDS.lines.forEach(function (line) {
      text.appendChild(element("p", "agree-line", line));
    });
    text.appendChild(element("p", "agree-note", WORDS.note));
    frame.appendChild(text);

    var actions = element("div", "agree-actions");
    var button = element("button", "agree-button", WORDS.button);
    button.type = "button";
    button.addEventListener("click", agree);
    actions.appendChild(button);
    frame.appendChild(actions);

    dialog.appendChild(frame);
    // Escape asks the dialog to cancel; refuse.
    dialog.addEventListener("cancel", function (event) { event.preventDefault(); });
    // If the browser closes it anyway (some browsers let a second Escape
    // through), open it again until the visitor agrees.
    dialog.addEventListener("close", function () {
      if (box === dialog) showDialog(dialog);
    });
    return dialog;
  }

  /* ---- Opening and closing ---- */

  function showDialog(dialog) {
    if (typeof dialog.showModal === "function") {
      try {
        if (!dialog.open) dialog.showModal();
        return;
      } catch (error) {
        // Fall through to the plain version below.
      }
    }
    // Browsers without showModal: open it in place and make the rest of the
    // page inert by hand, including parts a page script adds while it is open.
    dialog.setAttribute("open", "");
    dialog.classList.add("agree-dialog--plain");
    Array.prototype.forEach.call(document.body.children, makeInert);
    if (typeof MutationObserver === "function" && !watcher) {
      watcher = new MutationObserver(function (changes) {
        changes.forEach(function (change) {
          Array.prototype.forEach.call(change.addedNodes, makeInert);
        });
      });
      watcher.observe(document.body, { childList: true });
    }
  }

  function makeInert(part) {
    if (part.nodeType === 1 && part !== box && !part.inert) {
      part.inert = true;
      madeInert.push(part);
    }
  }

  function show() {
    if (box) return;
    if (!document.body) {
      document.addEventListener("DOMContentLoaded", show, { once: true });
      return;
    }
    before = document.activeElement;
    box = build();
    document.body.appendChild(box);
    showDialog(box);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("keyup", stopKey, true);
    window.addEventListener("keypress", stopKey, true);
    document.addEventListener("focusin", keepFocus, true);
    firstFocusable().focus();
  }

  function agree() {
    saveVersion();
    hide();
  }

  function hide() {
    if (!box) return;
    var dialog = box;
    box = null;    // first, so the close handler does not reopen it
    window.removeEventListener("keydown", onKey, true);
    window.removeEventListener("keyup", stopKey, true);
    window.removeEventListener("keypress", stopKey, true);
    document.removeEventListener("focusin", keepFocus, true);
    if (dialog.open && typeof dialog.close === "function") dialog.close();
    if (watcher) watcher.disconnect();
    watcher = null;
    madeInert.forEach(function (part) { part.inert = false; });
    madeInert = [];
    dialog.remove();
    returnFocus();
  }

  // Focus goes back to what had it before. On a fresh page that is the page
  // itself: focus the top of the body for a moment, so the next Tab starts
  // from the top (the skip link) and not from where the removed box was.
  function returnFocus() {
    var target = before;
    before = null;
    if (target && target !== document.body && target.isConnected && typeof target.focus === "function") {
      target.focus({ preventScroll: true });
      return;
    }
    if (document.activeElement && document.activeElement !== document.body && typeof document.activeElement.blur === "function") {
      document.activeElement.blur();
    }
    var hadTabindex = document.body.hasAttribute("tabindex");
    if (!hadTabindex) document.body.setAttribute("tabindex", "-1");
    document.body.focus({ preventScroll: true });
    if (!hadTabindex) document.body.removeAttribute("tabindex");
  }

  /* ---- Keyboard: keep focus inside, Escape does nothing ---- */

  function focusables() {
    return box ? Array.prototype.slice.call(box.querySelectorAll(FOCUSABLE)) : [];
  }

  function firstFocusable() {
    return focusables()[0] || box;
  }

  function onKey(event) {
    if (!box) return;
    // Keys pressed while the box is open belong to the box, not to the page
    // behind (whose own shortcuts must not run).
    event.stopPropagation();
    if (event.key === "Escape" || event.key === "Esc") {
      event.preventDefault();
      return;
    }
    if (event.key !== "Tab") return;
    // Move focus ourselves, so Tab and Shift+Tab cycle inside the box and
    // never reach the browser's address bar or the page.
    event.preventDefault();
    var items = focusables();
    if (!items.length) {
      box.focus();
      return;
    }
    var at = items.indexOf(document.activeElement);
    var next;
    if (event.shiftKey) next = at <= 0 ? items[items.length - 1] : items[at - 1];
    else next = at === -1 || at === items.length - 1 ? items[0] : items[at + 1];
    next.focus();
  }

  function stopKey(event) {
    if (box) event.stopPropagation();
  }

  // If anything moves focus out of the box (a page script, a click on the
  // browser chrome and back), bring it back.
  function keepFocus(event) {
    if (box && !box.contains(event.target)) firstFocusable().focus();
  }

  // Agreeing in another tab of this site closes the box here too.
  window.addEventListener("storage", function (event) {
    if (box && event.key === KEY && VERSION && event.newValue === VERSION) hide();
  });

  window.HubAgreement = Object.freeze({
    KEY: KEY,
    version: VERSION || null,
    isAgreed: isAgreed,
    show: show,
  });

  if (!isAgreed()) show();
})();
