/* Shared behaviour for every page on alex-markin.com.
   Each block no-ops when its elements are absent, so the same file can be
   loaded by any page. See DESIGN-SYSTEM.md before editing. */
(function () {
  function ago(iso) {
    var s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
    var units = [
      [31536000, "year"], [2592000, "month"], [604800, "week"],
      [86400, "day"], [3600, "hour"], [60, "min"]
    ];
    for (var i = 0; i < units.length; i++) {
      var n = Math.floor(s / units[i][0]);
      if (n >= 1) {
        var plural = n > 1 && units[i][1] !== "min" ? "s" : "";
        return n + " " + units[i][1] + plural + " ago";
      }
    }
    return "just now";
  }

  // Public GitHub data only: profiles show their latest public activity and
  // repositories show their star count. Never substitute a fixed value when
  // GitHub is unavailable. A short session cache avoids spending the public API
  // limit on repeat visits.
  document.querySelectorAll(".ago[data-user], .ago[data-repo]").forEach(function (el) {
    var repo = el.dataset.repo;
    var path = repo
      ? "repos/" + repo.split("/").map(encodeURIComponent).join("/")
      : "users/" + encodeURIComponent(el.dataset.user) + "/events/public?per_page=1";
    var key = (repo ? "github-stars-v1:" : "github-activity-v1:") + path;
    var maxAge = 15 * 60 * 1000;

    function valid(value) {
      if (repo) return typeof value === "number" && Number.isInteger(value) && value >= 0;
      var time = typeof value === "string" ? new Date(value).getTime() : NaN;
      return Number.isFinite(time) && time <= Date.now();
    }

    function render(value) {
      if (repo) {
        el.textContent = value + (value === 1 ? " star" : " stars");
        el.title = "GitHub stars: " + repo;
        return;
      }
      el.textContent = "upd " + ago(value);
      el.title = "Latest public GitHub activity: " + new Date(value).toISOString();
    }

    try {
      var cached = JSON.parse(sessionStorage.getItem(key));
      if (cached && typeof cached.at === "number" && cached.at <= Date.now() &&
          Date.now() - cached.at < maxAge && valid(cached.value)) {
        render(cached.value);
        return;
      }
    } catch (error) { /* blocked storage must not prevent fetching */ }

    var controller = new AbortController();
    var timeout = setTimeout(function () { controller.abort(); }, 8000);
    fetch("https://api.github.com/" + path, {
      headers: { Accept: "application/vnd.github+json" },
      credentials: "omit",
      referrerPolicy: "no-referrer",
      signal: controller.signal
    }).then(function (response) {
      if (!response.ok) throw new Error("GitHub data unavailable");
      return response.json();
    }).then(function (data) {
      var value = repo ? data && data.stargazers_count
        : Array.isArray(data) && data[0] && data[0].created_at;
      if (!valid(value)) throw new Error("Missing GitHub data");
      render(value);
      try {
        sessionStorage.setItem(key, JSON.stringify({ value: value, at: Date.now() }));
      } catch (error) { /* the live label still works without storage */ }
      clearTimeout(timeout);
    }).catch(function () {
      clearTimeout(timeout);
      // Empty spans collapse; offline, empty feeds, and rate limits stay quiet.
    });
  });

  // live local clock — copenhagen and berlin share one timezone
  var clock = document.querySelector(".clock");
  if (clock && window.Intl) {
    var fmt = new Intl.DateTimeFormat("en-US", {
      timeZone: "Europe/Copenhagen", hour: "numeric", minute: "2-digit", hour12: true
    });
    var tick = function () {
      clock.textContent = " · " + fmt.format(new Date()).toLowerCase().replace(" ", "");
    };
    tick();
    setInterval(tick, 30000);
  }

  // Choose independently of the appearance seed on every homepage load.
  // Keep the authored fallback until the selected local photograph has loaded.
  var flickrPhoto = document.querySelector("[data-flickr-photo]");
  if (flickrPhoto) {
    var flickrFigure = flickrPhoto.closest("figure");
    var flickrLinks = flickrFigure.querySelectorAll("[data-flickr-photo-link], [data-flickr-photo-title]");
    var flickrTitle = flickrFigure.querySelector("[data-flickr-photo-title]");
    fetch("flickr-photos.json", { cache: "no-cache" }).then(function (response) {
      if (!response.ok) throw new Error("Photo selection unavailable");
      return response.json();
    }).then(function (photos) {
      if (!Array.isArray(photos) || !photos.length) return;
      var selected = photos[Math.floor(Math.random() * photos.length)];
      var preview = new Image();
      preview.onload = function () {
        flickrPhoto.width = selected.width;
        flickrPhoto.height = selected.height;
        flickrPhoto.src = selected.src;
        flickrPhoto.alt = selected.title;
        flickrTitle.textContent = selected.title;
        flickrLinks.forEach(function (link) { link.href = selected.href; });
      };
      preview.src = selected.src;
    }).catch(function () { /* the local fallback remains visible */ });
  }

  // The profile portrait picks a self-portrait from its own album on every
  // full load, avoiding an immediate repeat within the tab. The authored
  // portrait stays until the chosen image has loaded.
  var portrait = document.querySelector("[data-flickr-portrait]");
  if (portrait) {
    var portraitKey = "flickr-portrait-last";
    fetch("flickr-portraits.json", { cache: "no-cache" }).then(function (response) {
      if (!response.ok) throw new Error("Portrait selection unavailable");
      return response.json();
    }).then(function (photos) {
      if (!Array.isArray(photos) || !photos.length) return;
      var last = null;
      try { last = sessionStorage.getItem(portraitKey); } catch (error) { /* no repeat guard */ }
      var choices = photos.filter(function (photo) { return photo.src !== last; });
      if (!choices.length) choices = photos;
      var selected = choices[Math.floor(Math.random() * choices.length)];
      var preview = new Image();
      var show = function () {
        portrait.classList.add("photo--flickr");
        portrait.src = selected.src;
        portrait.alt = "Self-portrait of alex markin";
        try { sessionStorage.setItem(portraitKey, selected.src); } catch (error) { /* still shown */ }
      };
      // Decoding first avoids a blank frame in Safari during the swap.
      preview.onload = function () {
        if (preview.decode) preview.decode().then(show, show);
        else show();
      };
      preview.src = selected.src;
    }).catch(function () { /* the authored portrait remains visible */ });
  }

  // Selected internal routes carry the active generated edition with them.
  // Watching the root keeps their URLs current after the homepage control
  // composes a new look without reloading the document.
  function syncAppearanceLinks() {
    var root = document.documentElement;
    var look = root.getAttribute("data-look");
    var seed = root.getAttribute("data-edition-seed");
    if (!look || !seed) return;
    document.querySelectorAll("a[data-preserve-appearance]").forEach(function (link) {
      var url = new URL(link.getAttribute("href"), window.location.href);
      url.searchParams.set("look", look);
      url.searchParams.set("seed", seed);
      link.href = url.pathname + url.search + url.hash;
    });
  }

  syncAppearanceLinks();
  if (window.MutationObserver) {
    new MutationObserver(syncAppearanceLinks).observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-look", "data-edition-seed"]
    });
  }

  // execCommand copies whatever is currently selected, so text the visitor has
  // highlighted on the page wins over the textarea unless we drop that selection
  // first and take focus. Without this a copy control can report success while
  // the clipboard still holds the visitor's own selection.
  function fallbackCopy(text) {
    var area = document.createElement("textarea");
    var previous = document.activeElement;
    area.value = text;
    area.setAttribute("readonly", "");
    area.className = "copy-source";
    document.body.appendChild(area);
    var selection = document.getSelection();
    if (selection) selection.removeAllRanges();
    // the textarea sits off-screen, so focus must not scroll to it
    area.focus({ preventScroll: true });
    area.select();
    // .select() alone is unreliable on ios safari
    area.setSelectionRange(0, area.value.length);
    var copied = false;
    try {
      copied = document.execCommand("copy");
    } finally {
      area.remove();
      if (previous && previous.focus) previous.focus({ preventScroll: true });
    }
    return copied ? Promise.resolve() : Promise.reject();
  }

  function writeClipboard(text) {
    if (!navigator.clipboard || !window.isSecureContext) return fallbackCopy(text);
    return navigator.clipboard.writeText(text).catch(function () {
      return fallbackCopy(text);
    });
  }

  // Build the Markdown from the page's semantic HTML at click time, so edits
  // to the page content are automatically reflected in the copied version.
  var copyButton = document.querySelector("[data-copy-markdown]");
  if (copyButton) {
    function inlineMarkdown(el) {
      return Array.from(el.childNodes).map(function (node) {
        if (node.nodeType === Node.TEXT_NODE) return node.textContent;
        if (node.nodeType !== Node.ELEMENT_NODE) return "";
        // timed steps and note labels stay in the sentence with a real gap
        if (node.matches(".recipe-time, .recipe-note-label")) {
          return node.textContent.trim() + " ";
        }
        // machine-voice annotations are re-attached by the caller, never inlined
        if (node.matches(".leader, .ago, .clock, .tag, .dates, .measure")) return "";
        if (node.tagName === "A") {
          var label = node.textContent.trim();
          // an anchor without href resolves to the current page, which would
          // silently link the row to itself
          return node.getAttribute("href") ? "[" + label + "](" + node.href + ")" : label;
        }
        if (node.tagName === "BR") return "  \n";
        return inlineMarkdown(node);
      }).join("").replace(/\s+/g, " ").trim();
    }

    // an element that renders as nothing (empty, or only machine-voice spans)
    // must not leave a bullet or an indented blank behind
    function push(lines, prefix, text) {
      if (text) lines.push(prefix + text);
    }

    function pageMarkdown() {
      var lines = [];
      var intro = document.querySelector(".intro, .catalogue-header");
      var title = intro ? intro.querySelector(".name") : document.querySelector(".columns h1");
      var tagline = intro && intro.querySelector(".tagline");
      var meta = intro && intro.querySelector(".meta");

      if (title) push(lines, "# ", title.textContent.trim());
      if (tagline) push(lines, "\n", tagline.textContent.trim());
      if (meta) {
        var metaCopy = meta.cloneNode(true);
        metaCopy.querySelectorAll(".clock").forEach(function (el) { el.remove(); });
        push(lines, "", metaCopy.textContent.trim());
      }

      document.querySelectorAll(".columns section:not([hidden]):not([data-copy-page-ignore]), .slide-group").forEach(function (section) {
        // Product landing sections may use the display-sized .name treatment
        // for their subject instead of the smaller machine-voice heading.
        var heading = section.querySelector(".heading, .name");
        if (!heading) return;
        // portfolio projects sit inside chapters, one level down
        var level = section.matches(".project") ? "### " : "## ";
        if (heading !== title) lines.push("", level + heading.textContent.trim(), "");

        // portfolio chapter openers: their text is live on the page
        section.querySelectorAll(":scope > .chapter-text > p").forEach(function (paragraph, index) {
          push(lines, index ? "\n" : "", inlineMarkdown(paragraph));
        });

        var flickrPhoto = section.querySelector("[data-flickr-photo]");
        var flickrPhotoLink = section.querySelector("[data-flickr-photo-link]");
        if (flickrPhoto && flickrPhoto.src && flickrPhotoLink && flickrPhotoLink.getAttribute("href")) {
          // the feed can hand us an untitled photo, so alt may still be empty
          lines.push("[![" + (flickrPhoto.alt || "photo") + "](" + flickrPhoto.src + ")]" +
            "(" + flickrPhotoLink.href + ")");
          return;
        }

        // standalone prose (e.g. the cv profile) has no list to walk
        section.querySelectorAll(":scope > .tagline, :scope > .meta, :scope > .desc").forEach(function (prose) {
          push(lines, "", inlineMarkdown(prose));
        });

        section.querySelectorAll(":scope > ul > li").forEach(function (item) {
          var row = item.matches(".row") ? item : item.querySelector(":scope > .row");
          if (!row) return;
          var link = row.querySelector("a");
          // rows may be annotated by a category, date range, or recipe measure
          var tag = row.querySelector(".tag") || row.querySelector(".dates") || row.querySelector(".measure");
          var desc = item.querySelector(":scope > .desc");
          var notes = item.querySelector(":scope > .notes");
          var text = link && link.getAttribute("href")
            ? "[" + link.textContent.trim() + "](" + link.href + ")"
            : inlineMarkdown(row);
          if (!text) return;
          if (tag && tag.textContent.trim()) text += " · " + tag.textContent.trim();
          lines.push("- " + text);
          if (desc) push(lines, "  ", inlineMarkdown(desc));
          if (notes) {
            notes.querySelectorAll("li").forEach(function (note) {
              push(lines, "  - ", inlineMarkdown(note));
            });
          }
        });

        var recipeMethod = section.querySelector(":scope > .recipe-method");
        if (recipeMethod) {
          lines.push("", "### method", "");
          recipeMethod.querySelectorAll(":scope > li").forEach(function (step, index) {
            push(lines, (index + 1) + ". ", inlineMarkdown(step));
          });
        }

        var recipeNote = section.querySelector(":scope > .recipe-note");
        if (recipeNote) push(lines, "", inlineMarkdown(recipeNote));

        // portfolio slides: each image with its alt text, then any slide text
        section.querySelectorAll(":scope > .slide:not([hidden])").forEach(function (slide) {
          var image = slide.querySelector("img");
          if (image && image.alt) lines.push("", "![" + image.alt + "](" + (image.currentSrc || image.src) + ")");
          slide.querySelectorAll(".slide-text-body > p").forEach(function (paragraph) {
            push(lines, "\n", inlineMarkdown(paragraph));
          });
        });
      });

      var updated = document.querySelector(".footer > .footer-date");
      lines.push("", "---", "", "source: " + location.href);
      if (updated) lines.push(updated.textContent.trim());
      return lines.join("\n").replace(/\n{3,}/g, "\n\n") + "\n";
    }

    // the label is the only confirmation, so each click owns the full 1800ms:
    // an earlier click's pending timer would otherwise clear a later click's
    // "copied" while the visitor is still reading it
    var defaultLabel = copyButton.getAttribute("aria-label") || copyButton.textContent.trim();
    var feedback = copyButton.querySelector(".copy-markdown-feedback");
    var resetTimer;

    function flash(label, spokenLabel) {
      if (feedback) {
        feedback.textContent = label;
        copyButton.classList.add("is-feedback");
      } else {
        copyButton.textContent = label;
      }
      copyButton.setAttribute("aria-label", spokenLabel || label);
      window.clearTimeout(resetTimer);
      resetTimer = window.setTimeout(function () {
        if (feedback) {
          feedback.textContent = "";
          copyButton.classList.remove("is-feedback");
        } else {
          copyButton.textContent = defaultLabel;
        }
        copyButton.setAttribute("aria-label", defaultLabel);
      }, 1800);
    }

    copyButton.addEventListener("click", function () {
      var text = pageMarkdown();
      writeClipboard(text).then(function () {
        flash("copied", "copied as markdown");
      }).catch(function () {
        flash("failed", "copy failed");
      });
    });
  }

})();
