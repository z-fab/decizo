document.documentElement.classList.add("js");

// The agents, in tabs.
(function () {
  var list = document.querySelector(".tabs");
  var tabs = Array.prototype.slice.call(list.children);
  function pick(tab) {
    tabs.forEach(function (t) {
      var on = t === tab;
      t.setAttribute("aria-selected", on);
      t.tabIndex = on ? 0 : -1;
      document.getElementById(t.getAttribute("aria-controls")).hidden = !on;
    });
  }
  tabs.forEach(function (tab, i) {
    document.getElementById(tab.getAttribute("aria-controls")).setAttribute("role", "tabpanel");
    tab.addEventListener("click", function () { pick(tab); });
    tab.addEventListener("keydown", function (e) {
      var step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (!step) return;
      var next = tabs[(i + step + tabs.length) % tabs.length];
      pick(next); next.focus();
    });
  });
  list.hidden = false;
  pick(tabs[0]);
})();

document.querySelectorAll(".copy").forEach(function (button) {
  button.hidden = false;
  button.addEventListener("click", function () {
    var code = button.parentNode.querySelector("code");
    function say(text) { button.textContent = text; setTimeout(function () { button.textContent = "Copy"; }, 1800); }
    function byHand() {
      var sel = getSelection(), range = document.createRange(), ok = false;
      range.selectNodeContents(code); sel.removeAllRanges(); sel.addRange(range);
      try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
      if (ok) sel.removeAllRanges();
      say(ok ? "Copied" : "Press ⌘C");
    }
    if (navigator.clipboard) navigator.clipboard.writeText(code.textContent).then(function () { say("Copied"); }, byHand); else byHand();
  });
});

// The way of a card: the picture of the card in the stage that was picked.
(function () {
  var rail = document.querySelector(".rail"), steps = document.querySelector(".steps");
  var tabs = Array.prototype.slice.call(rail.children), at = 0;
  function pick(i, move) {
    steps.style.setProperty("--from", (i < at ? -48 : 48) + "px");
    tabs.forEach(function (t, k) {
      var step = document.getElementById(t.getAttribute("aria-controls"));
      t.setAttribute("aria-selected", k === i); t.tabIndex = k === i ? 0 : -1;
      t.classList.toggle("past", k < i);
      step.classList.toggle("on", k === i);
    });
    steps.classList.toggle("go", !!move);
    at = i;
  }
  tabs.forEach(function (t, i) {
    document.getElementById(t.getAttribute("aria-controls")).setAttribute("role", "tabpanel");
    t.addEventListener("click", function () { if (i !== at) pick(i, true); });
    t.addEventListener("keydown", function (e) {
      var by = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (!by) return;
      var next = (i + by + tabs.length) % tabs.length;
      pick(next, true); tabs[next].focus();
    });
  });
  rail.hidden = false;
  pick(1);
})();
