/* GymFlow motion: heavy iron-plate stamp-in + phone drop-settle.
   No-op without GSAP / with reduced motion. Never hides content. */
(function () {
  "use strict";
  if (!window.gsap) return;
  if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  var gsap = window.gsap;
  if (window.ScrollTrigger) gsap.registerPlugin(window.ScrollTrigger);

  /* hero: stencil headline slams in like a plate dropped on the floor */
  gsap.from(".hero-copy h1", { y: -46, scale: 1.06, rotation: -1.2, opacity: 0,
    duration: .8, ease: "bounce.out", clearProps: "transform,opacity" });
  gsap.from(".stencil-kicker, .lede, .hero-points > div, .hero-copy .honest",
    { y: 26, opacity: 0, duration: .65, stagger: .09, delay: .25,
      ease: "power3.out", clearProps: "transform,opacity" });
  gsap.from(".phone", { y: 70, rotation: 2.5, opacity: 0, duration: .95, delay: .2,
    ease: "elastic.out(1, .62)", clearProps: "transform,opacity" });

  /* plates stamp in with a heavy settle as sections scroll */
  if (window.ScrollTrigger) {
    gsap.utils.toArray(".sec-head .plate").forEach(function (plate) {
      gsap.from(plate, { scale: 1.7, rotation: -24, opacity: 0, duration: .7,
        ease: "bounce.out", clearProps: "transform,opacity",
        scrollTrigger: { trigger: plate, start: "top 88%", once: true } });
    });
    ScrollTrigger.batch(".panel, .rem-card", {
      start: "top 92%", once: true,
      onEnter: function (els) {
        gsap.from(els, { y: 34, rotation: .6, opacity: 0, duration: .6,
          stagger: .08, ease: "power3.out", clearProps: "transform,opacity" });
      }
    });
  }
  /* safety net: nothing may stay hidden */
  setTimeout(function () {
    document.querySelectorAll(".hero-copy h1,.phone,.panel,.rem-card").forEach(function (el) {
      el.style.opacity = ""; el.style.transform = "";
    });
  }, 4000);
})();
