/* Present mode for /portfolio/: one slide at a time, full screen.
   Opens from the "view as slides" button, or by clicking a slide with a mouse.
   Click, arrow keys, space and swipes move between slides; escape, "close"
   or the browser's back button return to the scrolling page at the slide you
   stopped on. #present-07 opens at slide 7. A chapter opener's slide is hidden
   on the page (its text is written out there), so closing on one returns to
   that chapter's heading instead.
   Without JavaScript the page stays a plain scrolling list. */
(function () {
  var figures = Array.prototype.slice.call(document.querySelectorAll(".slide"));
  var start = document.querySelector("[data-present-start]");
  var main = document.querySelector("main");
  if (!figures.length || !start) return;

  // an animated slide carries a still first frame for reduced motion; the
  // slideshow honours the same preference as the page
  var reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)");

  var slides = figures.map(function (figure) {
    var img = figure.querySelector("img");
    var still = figure.querySelector("source[data-still]");
    figure.tabIndex = -1; // focus lands here when the slideshow closes
    return {
      figure: figure,
      img: img,
      alt: img.alt,
      get srcset() { return still && reduceMotion && reduceMotion.matches ? still.getAttribute("srcset") : img.getAttribute("srcset"); },
      get src() { return still && reduceMotion && reduceMotion.matches ? still.getAttribute("srcset").split(" ")[0] : img.getAttribute("src"); }
    };
  });

  var root = document.createElement("div");
  root.className = "presenter";
  root.hidden = true;
  root.tabIndex = -1;
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-modal", "true");
  root.setAttribute("aria-label", "slideshow");
  root.setAttribute("aria-describedby", "presenter-help");
  root.innerHTML =
    '<p class="sr-only" id="presenter-help">arrow keys or space move between slides; escape closes the slideshow.</p>' +
    '<img class="presenter-image" alt="" sizes="100vw" />' +
    '<p class="sr-only presenter-announce" aria-live="polite"></p>' +
    '<div class="presenter-bar">' +
    '<button class="presenter-control" type="button" data-step="-1" aria-label="previous slide">←</button>' +
    '<span class="presenter-count" aria-hidden="true"></span>' +
    '<button class="presenter-control" type="button" data-step="1" aria-label="next slide">→</button>' +
    '<button class="presenter-control presenter-close" type="button">close</button>' +
    "</div>";
  document.body.appendChild(root);

  var image = root.querySelector(".presenter-image");
  var count = root.querySelector(".presenter-count");
  var announce = root.querySelector(".presenter-announce");
  var closeButton = root.querySelector(".presenter-close");
  var current = 0;
  var pushed = false;
  var backPending = false;
  var idleTimer = 0;
  var preloads = [new Image(), new Image()];
  var touchScreen = window.matchMedia && window.matchMedia("(hover: none) and (pointer: coarse)").matches;

  function pad(n) { return (n < 10 ? "0" : "") + n; }

  function warm(slide, i) {
    if (!slide) return;
    preloads[i].sizes = "100vw";
    preloads[i].srcset = slide.srcset;
    preloads[i].src = slide.src;
  }

  function show(index) {
    current = Math.max(0, Math.min(slides.length - 1, index));
    var slide = slides[current];
    image.srcset = slide.srcset;
    image.src = slide.src;
    image.alt = slide.alt;
    count.textContent = pad(current + 1) + " / " + pad(slides.length);
    announce.textContent = (current + 1) + " of " + slides.length + (slide.alt ? ": " + slide.alt : "");
    history.replaceState(history.state, "", "#present-" + pad(current + 1));
    warm(slides[current + 1], 0);
    warm(slides[current - 1], 1);
  }

  // only pointer movement brings the controls back, so stepping through a
  // talk with the keyboard or clicks keeps the slide clean
  function wake() {
    root.classList.remove("is-idle");
    clearTimeout(idleTimer);
    idleTimer = setTimeout(function () { root.classList.add("is-idle"); }, 2500);
  }

  function open(index, options) {
    if (!root.hidden) return show(index);
    if (options.push) {
      history.pushState({ present: true }, "", "#present-" + pad(index + 1));
      pushed = true;
    }
    root.hidden = false;
    if (main) main.inert = true;
    document.documentElement.classList.add("is-presenting");
    show(index);
    root.focus();
    wake();
    if (options.fullscreen && root.requestFullscreen && !document.fullscreenElement) {
      root.requestFullscreen().catch(function () {});
    }
  }

  // the visible part of closing; runs once, whatever started it
  function finishClose() {
    if (root.hidden) return;
    root.hidden = true;
    pushed = false;
    backPending = false;
    clearTimeout(idleTimer);
    if (main) main.inert = false;
    document.documentElement.classList.remove("is-presenting");
    var figure = slides[current].figure;
    var target = figure;
    var block = "center";
    if (figure.hidden) {
      var chapter = figure.closest(".chapter");
      var heading = chapter && chapter.querySelector(":scope > .heading");
      if (heading) {
        heading.tabIndex = -1;
        target = heading;
        block = "start";
      }
    }
    history.replaceState(null, "", "#" + target.id);
    var exiting = document.fullscreenElement ? document.exitFullscreen() : null;
    // leaving full screen restores the old scroll position and refuses focus
    // until it has ended, so scroll and focus only after that
    Promise.resolve(exiting).catch(function () {}).then(function () {
      requestAnimationFrame(function () {
        target.scrollIntoView({ block: block });
        target.focus({ preventScroll: true });
      });
    });
  }

  function close() {
    if (root.hidden || backPending) return;
    // undo the history entry added on open; popstate then finishes closing
    if (pushed && history.state && history.state.present) {
      // a second close before popstate must neither go back twice nor
      // rewrite the entry that is about to be left
      pushed = false;
      backPending = true;
      history.back();
    } else finishClose();
  }

  function step(delta) { show(current + delta); }

  start.hidden = false;
  start.addEventListener("click", function () { open(0, { push: true, fullscreen: true }); });

  // on phones a tap is part of scrolling, so only the button opens the slideshow there
  if (!touchScreen) {
    slides.forEach(function (slide, index) {
      slide.img.classList.add("is-presentable");
      slide.img.addEventListener("click", function () { open(index, { push: true, fullscreen: true }); });
    });
  }

  root.addEventListener("click", function (event) {
    var control = event.target.closest("button");
    if (control) {
      // after a mouse click focus goes back to the slideshow, so space keeps meaning "next"
      if (event.detail > 0) root.focus({ preventScroll: true });
      if (control === closeButton) close();
      else step(Number(control.getAttribute("data-step")));
      return;
    }
    // the left third goes back, anywhere else goes forward
    step(event.clientX < window.innerWidth / 3 ? -1 : 1);
  });

  root.addEventListener("mousemove", wake);

  document.addEventListener("keydown", function (event) {
    if (root.hidden || event.metaKey || event.ctrlKey || event.altKey) return;
    var key = event.key;
    var onButton = document.activeElement && document.activeElement.tagName === "BUTTON";
    if (onButton && (key === " " || key === "Enter")) return; // let the button press itself
    if (key === "Escape") close();
    else if (key === "ArrowRight" || key === "ArrowDown" || key === "PageDown" || (key === " " && !event.shiftKey)) step(1);
    else if (key === "ArrowLeft" || key === "ArrowUp" || key === "PageUp" || (key === " " && event.shiftKey)) step(-1);
    else if (key === "Home") step(-slides.length);
    else if (key === "End") step(slides.length);
    else if (key === "Tab") {
      // keep focus inside the slideshow: cycle through its own buttons
      var buttons = Array.prototype.slice.call(root.querySelectorAll("button"));
      var at = buttons.indexOf(document.activeElement);
      var next = event.shiftKey ? (at <= 0 ? buttons.length - 1 : at - 1) : (at + 1) % buttons.length;
      buttons[next].focus();
    } else return;
    event.preventDefault();
  });

  // leaving full screen (escape inside full screen never reaches keydown) ends the slideshow
  document.addEventListener("fullscreenchange", function () {
    if (!document.fullscreenElement && !root.hidden) close();
  });

  // the back button closes the slideshow instead of leaving the page
  window.addEventListener("popstate", function () {
    if (!root.hidden) finishClose();
  });

  function linkedSlide() {
    var match = /^#present-(\d+)$/.exec(location.hash);
    return match ? Number(match[1]) - 1 : -1;
  }

  window.addEventListener("hashchange", function () {
    var index = linkedSlide();
    if (index >= 0 && root.hidden) open(index, { push: false, fullscreen: false });
  });

  var touchX = null;
  root.addEventListener("touchstart", function (event) { touchX = event.touches[0].clientX; }, { passive: true });
  root.addEventListener("touchend", function (event) {
    if (touchX === null) return;
    var dx = event.changedTouches[0].clientX - touchX;
    touchX = null;
    if (Math.abs(dx) > 40) {
      step(dx < 0 ? 1 : -1);
      event.preventDefault(); // no click after a swipe, so one swipe is one step
    }
  });

  var linked = linkedSlide();
  if (linked >= 0) open(linked, { push: false, fullscreen: false });
})();
