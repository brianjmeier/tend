const tour = document.querySelector("#tour");
for (const link of document.querySelectorAll("[data-at]")) {
  link.addEventListener("click", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey)
      return;
    if (!tour.canPlayType("video/mp4") || tour.error) return;
    event.preventDefault();
    tour.currentTime = Number(link.dataset.at);
    tour.focus({ preventScroll: true });
    tour.scrollIntoView({ block: "center" });
    tour.play().catch(() => tour.focus());
  });
}
