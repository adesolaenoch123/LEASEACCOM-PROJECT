(function () {
    var root = document.querySelector(".auth-hero-slideshow");
    if (!root) return;

    var slides = Array.prototype.slice.call(root.querySelectorAll(".auth-hero-slide"));
    if (slides.length < 2) return;

    var reducedMotion = window.matchMedia &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reducedMotion) return;

    var current = 0;
    window.setInterval(function () {
        var next = (current + 1) % slides.length;
        if (!slides[next].complete || !slides[next].naturalWidth) return;

        slides[current].classList.remove("is-active");
        slides[next].classList.add("is-active");
        current = next;
    }, 3000);
})();
