/*
  Makes the hub an app that can be installed, and that opens without a
  connection. Used by index.html and report.html.

  1. Offline use: asks the browser to keep the hub's service worker
     (sw.js, in the site's top folder; it explains what is saved and why).
     If the browser cannot (an old browser, or a page not served over
     HTTPS), the hub works as before, online only.

  2. The "Install app" button at the right of the tab bar (index.html).
     It stays hidden unless the browser says the hub can be installed
     (the browser's "beforeinstallprompt" event; Microsoft Edge and Google
     Chrome on computers send it). Choosing it opens the browser's own
     install question. It is not shown:
       - on screens or windows 900 pixels wide or less, where it would not
         fit beside the tabs; there the browser shows its own offer (an
         icon in the address bar, or a banner on phones), and the About
         tab explains how to install, including "Add to Home Screen";
       - on this computer's own addresses (localhost), as in the offline
         download package: an app installed from there would open only
         while that copy is running.
     Other browsers: the About tab says how to install from the browser's menu.
*/
"use strict";

(function () {
  // ---- 1. Offline use ----------------------------------------------------------------
  // Registered after the page has loaded, so it never slows the first view.
  // updateViaCache "none": the browser always checks the server for a newer
  // sw.js, so a new publish of the site is picked up on the next visit.
  if ("serviceWorker" in navigator && window.isSecureContext) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).catch((error) => {
        console.info(`Offline use is not available here: ${error.message}`);
      });
    });
  }

  // ---- 2. The Install app button --------------------------------------------------------
  const button = document.getElementById("install-app");
  if (!button) return; // report.html has no button

  const onThisComputer = /^(localhost|127(\.\d+){3}|\[::1\])$/.test(window.location.hostname);
  // The same width as in css/style.css, where the button is hidden.
  const narrow = window.matchMedia("(max-width: 900px)");
  let offer = null; // the browser's install offer, kept until the button is used

  window.addEventListener("beforeinstallprompt", (event) => {
    if (onThisComputer || narrow.matches) return; // the browser shows its own offer
    event.preventDefault(); // show the hub's button instead of the browser's banner
    offer = event;
    button.hidden = false;
  });

  button.addEventListener("click", async () => {
    if (!offer) return;
    const shown = offer;
    offer = null;
    // The browser's offer can be used once, so the button goes away. If it
    // had keyboard focus, focus moves to the open tab's link beside it.
    const hadFocus = document.activeElement === button;
    button.hidden = true;
    const openTab = document.querySelector('nav[aria-label="Hub sections"] a[aria-current="page"]');
    if (hadFocus && openTab) openTab.focus();
    try {
      await shown.prompt();
      const choice = await shown.userChoice;
      if (choice && choice.outcome === "accepted" && window.Hub) {
        window.Hub.announce("The Missouri Water Data Hub is being installed as an app.");
      }
    } catch (error) {
      console.info(`The install question could not be shown: ${error.message}`);
    }
  });

  // Installed (from the button or the browser's own menu): no button needed.
  window.addEventListener("appinstalled", () => {
    offer = null;
    button.hidden = true;
  });
})();
