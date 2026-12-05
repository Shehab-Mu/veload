import { afterEach, describe, expect, it, vi } from "vitest";
import { nextTick } from "vue";
import { mountSuspended } from "@nuxt/test-utils/runtime";
import OverlappingRequestsDemo from "~/components/OverlappingRequestsDemo.vue";
import OverlappingRequestsPage from "~/pages/demos/overlapping-requests.vue";

describe("overlapping requests demo", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("renders the page with a single heading, accessible live status, and both action buttons", async () => {
    const screen = await mountSuspended(OverlappingRequestsPage);

    expect(screen.findAll("h1")).toHaveLength(1);
    expect(screen.get("h1").text()).toContain("Overlapping requests");
    expect(screen.get('[data-testid="run-overlapping"]').text()).toContain(
      "Run overlapping requests",
    );
    expect(screen.get('[data-testid="reset-demo"]').text()).toContain("Reset");
    expect(screen.get('[data-testid="is-loading-value"]').text()).toBe("false");
    expect(screen.get('[data-testid="pending-count-value"]').text()).toBe("0");
    expect(screen.find('[aria-live="polite"]').exists()).toBe(true);
    expect(screen.find(".v-loading__overlay").exists()).toBe(false);

    screen.unmount();
  });

  it("keeps the loader visible when request A rejects while request B is pending, and hides it only after B resolves", async () => {
    const screen = await mountSuspended(OverlappingRequestsDemo);
    vi.useFakeTimers();

    await screen.get('[data-testid="run-overlapping"]').trigger("click");
    await nextTick();

    // t = 0ms: A started, delay has not elapsed yet
    expect(screen.get('[data-testid="pending-count-value"]').text()).toBe("1");
    expect(screen.get('[data-testid="is-loading-value"]').text()).toBe("false");
    expect(screen.get('[data-testid="request-a-status"]').text()).toBe("Pending");
    expect(screen.find(".v-loading__overlay").exists()).toBe(false);
    expect(screen.get('[data-testid="timeline-log"]').text()).toContain("A started");

    // t = 200ms: delayed loader appears
    await vi.advanceTimersByTimeAsync(200);
    await nextTick();

    expect(screen.get('[data-testid="is-loading-value"]').text()).toBe("true");
    expect(screen.find(".v-loading__overlay").exists()).toBe(true);
    expect(screen.get('[data-testid="timeline-log"]').text()).toContain("Loader shown");

    // t = 300ms: B starts overlapping with A
    await vi.advanceTimersByTimeAsync(100);
    await nextTick();

    expect(screen.get('[data-testid="pending-count-value"]').text()).toBe("2");
    expect(screen.get('[data-testid="is-loading-value"]').text()).toBe("true");
    expect(screen.get('[data-testid="request-b-status"]').text()).toBe("Pending");
    expect(screen.get('[data-testid="timeline-log"]').text()).toContain("B started");

    // t = 800ms: A rejects while B is still pending — loader MUST stay visible
    await vi.advanceTimersByTimeAsync(500);
    await nextTick();

    expect(screen.get('[data-testid="request-a-status"]').text()).toBe("Rejected");
    expect(screen.get('[data-testid="pending-count-value"]').text()).toBe("1");
    expect(screen.get('[data-testid="is-loading-value"]').text()).toBe("true");
    expect(screen.find(".v-loading__overlay").exists()).toBe(true);
    expect(screen.get('[data-testid="request-a-error"]').text()).toContain("A failed");
    expect(screen.get('[data-testid="timeline-log"]').text()).toContain("A rejected");

    // t = 2000ms: B resolves — loader hides cleanly
    await vi.advanceTimersByTimeAsync(1200);
    await nextTick();

    expect(screen.get('[data-testid="request-b-status"]').text()).toBe("Resolved");
    expect(screen.get('[data-testid="pending-count-value"]').text()).toBe("0");
    expect(screen.get('[data-testid="is-loading-value"]').text()).toBe("false");
    expect(screen.find(".v-loading__overlay").exists()).toBe(false);

    const logItems = screen
      .findAll('[data-testid="timeline-log"] li')
      .map((item) => item.text());

    expect(logItems.some((line) => line.includes("+0ms") && line.includes("A started"))).toBe(true);
    expect(logItems.some((line) => line.includes("+300ms") && line.includes("B started"))).toBe(true);
    expect(logItems.some((line) => line.includes("+800ms") && line.includes("A rejected"))).toBe(true);
    expect(logItems.some((line) => line.includes("+2000ms") && line.includes("B resolved"))).toBe(true);
    expect(logItems.some((line) => line.includes("+2000ms") && line.includes("Loader hidden"))).toBe(true);

    const resolvedIndex = logItems.findIndex((line) => line.includes("B resolved"));
    const hiddenIndex = logItems.findIndex((line) => line.includes("Loader hidden"));
    expect(resolvedIndex).toBeGreaterThan(-1);
    expect(hiddenIndex).toBeGreaterThan(resolvedIndex);

    screen.unmount();
  });

  it("resets an in-flight run cleanly without leaking stale timers or errors", async () => {
    const screen = await mountSuspended(OverlappingRequestsDemo);
    vi.useFakeTimers();

    await screen.get('[data-testid="run-overlapping"]').trigger("click");
    await vi.advanceTimersByTimeAsync(350);
    await nextTick();

    expect(screen.get('[data-testid="is-loading-value"]').text()).toBe("true");
    expect(screen.get('[data-testid="pending-count-value"]').text()).toBe("2");

    await screen.get('[data-testid="reset-demo"]').trigger("click");
    await nextTick();

    expect(screen.get('[data-testid="is-loading-value"]').text()).toBe("false");
    expect(screen.get('[data-testid="pending-count-value"]').text()).toBe("0");
    expect(screen.find('[data-testid="request-a-error"]').exists()).toBe(false);
    expect(screen.find('[data-testid="timeline-log"]').exists()).toBe(false);

    // Advancing past original settlement times must not mutate reset state.
    await vi.advanceTimersByTimeAsync(3000);
    await nextTick();

    expect(screen.get('[data-testid="is-loading-value"]').text()).toBe("false");
    expect(screen.get('[data-testid="pending-count-value"]').text()).toBe("0");
    expect(screen.find('[data-testid="request-a-error"]').exists()).toBe(false);
    expect(screen.find('[data-testid="timeline-log"]').exists()).toBe(false);

    screen.unmount();
  });
});
