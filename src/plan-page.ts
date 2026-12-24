import { planIdFromUrl } from "./page.ts";
import { planCheck } from "./plan-check.ts";
import { slidesButton } from "./slides-button.ts";

// The plan page is React inside Turbo: the order header with "Add" renders late and again later, so a
// MutationObserver puts our buttons back next to it.
export function watchPlanPage(): void {
  // After an update Firefox runs the new script next to the old, dead copy, whose elements would stay.
  for (const old of document.querySelectorAll("[data-pco-song-checker]")) {
    old.remove();
  }
  const check = planCheck();
  const slides = slidesButton((generated) => check.slidesDone(generated));

  const place = () => {
    const planId = planIdFromUrl(location.href);
    const add =
      planId &&
      document.querySelector('button[data-testid="order-add-plan-element"]');
    const header = add && add.parentElement;
    if (!header) {
      check.host.remove();
      slides.button.remove();
      check.hide();
      slides.hide();
      // Without "Add" on a plan page, React is only rendering its header again.
      if (!planId) {
        check.setPlan(null);
      }
      return;
    }
    if (
      check.host.parentElement !== header ||
      slides.button.parentElement !== header
    ) {
      // PCS's own button style, read from "Add" each time, since its class names change with PCS releases.
      check.button.className = add.className;
      slides.button.className = add.className;
      header.prepend(check.host, slides.button);
    }
    check.setPlan(planId);
  };
  // Only a plan page is watched; Turbo's navigation to and from one fires turbo:load.
  const observer = new MutationObserver(place);
  const watch = () => {
    place();
    if (planIdFromUrl(location.href)) {
      observer.observe(document.documentElement, {
        childList: true,
        subtree: true,
      });
    } else {
      observer.disconnect();
    }
  };
  watch();
  document.addEventListener("turbo:load", watch);
}
