<script setup lang="ts">
import {
  computed,
  effectScope,
  onMounted,
  onUnmounted,
  reactive,
  ref,
  shallowRef,
  watch,
} from "vue";
import type { EffectScope } from "vue";
import { VLoading, useDelayedLoading } from "veload";
import type { UseDelayedLoadingReturn } from "veload";
import CodeBlock from "./CodeBlock.vue";

export type RequestState = "idle" | "pending" | "rejected" | "resolved";
export type TimelineTone = "neutral" | "info" | "danger" | "success";

export interface TimelineEntry {
  id: number;
  elapsedMs: number;
  label: string;
  detail: string;
  tone: TimelineTone;
}

export interface OverlappingDemoConfig {
  loaderDelay: number;
  bStartAt: number;
  aFailAt: number;
  bResolveAt: number;
}

const DEFAULT_CONFIG: OverlappingDemoConfig = {
  loaderDelay: 200,
  bStartAt: 300,
  aFailAt: 800,
  bResolveAt: 2000,
};

const isReady = ref(false);
const isRunning = ref(false);
const requestAState = ref<RequestState>("idle");
const requestBState = ref<RequestState>("idle");
const errorMessage = ref("");
const liveAnnouncement = ref("Ready to run overlapping requests.");
const events = ref<TimelineEntry[]>([]);

const config = reactive<OverlappingDemoConfig>({ ...DEFAULT_CONFIG });

let activeRunId = 0;
let nextEventId = 1;
let runStartedAt = 0;
const timers = new Set<ReturnType<typeof setTimeout>>();

let loaderScope: EffectScope | null = null;
const loaderInstance = shallowRef<UseDelayedLoadingReturn | null>(null);

const isLoading = computed(() => loaderInstance.value?.isLoading.value ?? false);
const pendingCount = computed(
  () => loaderInstance.value?.pendingCount.value ?? 0,
);

function formatElapsed(ms: number): string {
  return `+${Math.max(0, Math.round(ms))}ms`;
}

function appendEvent(label: string, detail: string, tone: TimelineTone): void {
  const elapsedMs = runStartedAt > 0 ? Date.now() - runStartedAt : 0;
  events.value = [
    ...events.value,
    {
      id: nextEventId++,
      elapsedMs,
      label,
      detail,
      tone,
    },
  ];
}

function clearDemoTimers(): void {
  for (const timer of timers) {
    clearTimeout(timer);
  }
  timers.clear();
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      timers.delete(timer);
      resolve();
    }, Math.max(0, ms));
    timers.add(timer);
  });
}

function createLoaderInstance(delay: number): UseDelayedLoadingReturn {
  if (loaderScope) {
    loaderScope.stop();
    loaderScope = null;
  }

  const scope = effectScope(true);
  const created = scope.run(() => {
    const instance = useDelayedLoading({ delay });

    watch(
      instance.isLoading,
      (next, previous) => {
        if (next && !previous) {
          appendEvent(
            "Loader shown",
            `isLoading became true (pendingCount: ${instance.pendingCount.value}).`,
            "info",
          );
          liveAnnouncement.value = `Loader visible with ${instance.pendingCount.value} pending request${instance.pendingCount.value === 1 ? "" : "s"}.`;
        } else if (!next && previous) {
          appendEvent(
            "Loader hidden",
            "All overlapping requests settled and isLoading returned to false.",
            "success",
          );
          liveAnnouncement.value = "All requests finished. Loader hidden.";
        }
      },
      { flush: "sync" },
    );

    return instance;
  });

  if (!created) {
    scope.stop();
    throw new Error("Failed to initialize useDelayedLoading scope.");
  }

  loaderScope = scope;
  loaderInstance.value = created;
  return created;
}

createLoaderInstance(config.loaderDelay);

async function runOverlappingRequests(): Promise<void> {
  if (isRunning.value) {
    return;
  }

  clearDemoTimers();
  const runId = ++activeRunId;
  const loader = createLoaderInstance(config.loaderDelay);

  isRunning.value = true;
  requestAState.value = "idle";
  requestBState.value = "idle";
  errorMessage.value = "";
  events.value = [];
  runStartedAt = Date.now();

  const aFailAt = Math.max(0, config.aFailAt);
  const bStartAt = Math.max(0, config.bStartAt);
  const bDuration = Math.max(0, config.bResolveAt - bStartAt);

  const taskA = loader
    .execute(async () => {
      requestAState.value = "pending";
      appendEvent(
        "A started",
        `Queued to reject at ${formatElapsed(aFailAt)} (pendingCount: ${loader.pendingCount.value}).`,
        "neutral",
      );
      liveAnnouncement.value = "Request A started.";

      await wait(aFailAt);

      if (runId !== activeRunId) {
        return;
      }

      throw new Error("Simulated failure for Request A");
    })
    .catch(() => {
      if (runId !== activeRunId) {
        return;
      }

      requestAState.value = "rejected";
      errorMessage.value =
        "A failed: Request A rejected while Request B was still running, so the loader stayed visible.";
      appendEvent(
        "A rejected",
        `Handled error without hiding the loader (pendingCount: ${loader.pendingCount.value}, isLoading: ${loader.isLoading.value}).`,
        "danger",
      );
      liveAnnouncement.value =
        loader.pendingCount.value > 0
          ? `A failed. ${loader.pendingCount.value} request still pending; loader stays visible.`
          : "A failed.";
    });

  const taskB = (async () => {
    await wait(bStartAt);

    if (runId !== activeRunId) {
      return;
    }

    await loader.execute(async () => {
      requestBState.value = "pending";
      appendEvent(
        "B started",
        `Overlaps with A; resolves at ${formatElapsed(bStartAt + bDuration)} (pendingCount: ${loader.pendingCount.value}).`,
        "info",
      );
      liveAnnouncement.value = `Request B started. ${loader.pendingCount.value} requests pending.`;

      await wait(bDuration);

      if (runId !== activeRunId) {
        return;
      }

      requestBState.value = "resolved";
      appendEvent(
        "B resolved",
        "Last pending request completed cleanly.",
        "success",
      );
    });
  })();

  await Promise.all([taskA, taskB]);

  if (runId === activeRunId) {
    isRunning.value = false;
  }
}

function resetDemo(): void {
  activeRunId += 1;
  clearDemoTimers();
  createLoaderInstance(config.loaderDelay);
  isRunning.value = false;
  requestAState.value = "idle";
  requestBState.value = "idle";
  errorMessage.value = "";
  events.value = [];
  runStartedAt = 0;
  liveAnnouncement.value = "Demo reset. Ready to run overlapping requests.";
}

onMounted(() => {
  isReady.value = true;
});

onUnmounted(() => {
  activeRunId += 1;
  clearDemoTimers();
  if (loaderScope) {
    loaderScope.stop();
    loaderScope = null;
  }
});

const requestStatusLabel: Record<RequestState, string> = {
  idle: "Idle",
  pending: "Pending",
  rejected: "Rejected",
  resolved: "Resolved",
};

const exampleCode = computed(
  () => `<script setup lang="ts">
import { ref } from "vue";
import { VLoading, useDelayedLoading } from "veload";

const { isLoading, pendingCount, execute } = useDelayedLoading({
  delay: ${config.loaderDelay},
});
const errorMessage = ref("");

async function runOverlappingRequests() {
  errorMessage.value = "";

  const requestA = execute(async () => {
    await new Promise((resolve) => setTimeout(resolve, ${config.aFailAt}));
    throw new Error("Request A failed");
  }).catch(() => {
    // Request A rejected, but pendingCount stays > 0 while B is running.
    errorMessage.value = "A failed";
  });

  const requestB = (async () => {
    await new Promise((resolve) => setTimeout(resolve, ${config.bStartAt}));
    await execute(async () => {
      await new Promise((resolve) =>
        setTimeout(resolve, ${Math.max(0, config.bResolveAt - config.bStartAt)}),
      );
    });
  })();

  await Promise.all([requestA, requestB]);
}
<\/script>

<template>
  <VLoading :loading="isLoading" label="Running overlapping requests">
    <p>Pending requests: {{ pendingCount }}</p>
    <p v-if="errorMessage" role="status">{{ errorMessage }}</p>
  </VLoading>
</template>`,
);
</script>

<template>
  <section class="demo" aria-label="Overlapping requests interactive demo">
    <div class="demo__workspace">
      <div class="demo__stage">
        <div class="demo__toolbar">
          <div class="cluster">
            <button
              type="button"
              class="button button--primary"
              data-testid="run-overlapping"
              :disabled="!isReady || isRunning"
              @click="runOverlappingRequests"
            >
              Run overlapping requests
            </button>
            <button
              type="button"
              class="button button--ghost"
              data-testid="reset-demo"
              :disabled="!isReady"
              @click="resetDemo"
            >
              Reset
            </button>
          </div>

          <p class="visually-hidden" role="status" aria-live="polite" aria-atomic="true">
            {{ liveAnnouncement }}
          </p>
        </div>

        <dl class="demo__metrics" aria-label="Live composable state">
          <div class="metric">
            <dt class="metric__label"><code>isLoading</code></dt>
            <dd
              class="metric__value"
              :class="{ 'metric__value--active': isLoading }"
              data-testid="is-loading-value"
            >
              {{ isLoading ? "true" : "false" }}
            </dd>
          </div>

          <div class="metric">
            <dt class="metric__label"><code>pendingCount</code></dt>
            <dd class="metric__value" data-testid="pending-count-value">
              {{ pendingCount }}
            </dd>
          </div>

          <div class="metric">
            <dt class="metric__label">Request A</dt>
            <dd
              class="metric__badge"
              :class="`metric__badge--${requestAState}`"
              data-testid="request-a-status"
            >
              {{ requestStatusLabel[requestAState] }}
            </dd>
          </div>

          <div class="metric">
            <dt class="metric__label">Request B</dt>
            <dd
              class="metric__badge"
              :class="`metric__badge--${requestBState}`"
              data-testid="request-b-status"
            >
              {{ requestStatusLabel[requestBState] }}
            </dd>
          </div>
        </dl>

        <VLoading
          class="demo__overlay-host"
          :loading="isLoading"
          :inert-content="false"
          label="Running overlapping requests"
        >
          <div class="demo__preview" role="region" aria-label="Request activity preview">
            <p class="demo__preview-title">Tracked async work</p>
            <p class="demo__preview-copy">
              Request A starts at <code>+0ms</code> and rejects at
              <code>+{{ config.aFailAt }}ms</code>. Request B starts at
              <code>+{{ config.bStartAt }}ms</code> and resolves at
              <code>+{{ config.bResolveAt }}ms</code>.
            </p>
          </div>
        </VLoading>

        <p
          v-if="errorMessage"
          class="demo__error"
          role="status"
          aria-live="polite"
          data-testid="request-a-error"
        >
          {{ errorMessage }}
        </p>

        <div class="demo__timeline" aria-labelledby="timeline-heading">
          <div class="demo__timeline-head">
            <h2 id="timeline-heading" class="demo__timeline-title">Timeline</h2>
            <span class="badge">
              {{ events.length }} {{ events.length === 1 ? "event" : "events" }}
            </span>
          </div>

          <p v-if="events.length === 0" class="demo__timeline-empty">
            Click <strong>Run overlapping requests</strong> to record live
            timestamps for Request A, Request B, and the delayed loader.
          </p>

          <ol
            v-else
            class="timeline-list"
            aria-live="polite"
            data-testid="timeline-log"
          >
            <li
              v-for="entry in events"
              :key="entry.id"
              class="timeline-item"
              :class="`timeline-item--${entry.tone}`"
            >
              <span class="timeline-item__time">{{ formatElapsed(entry.elapsedMs) }}</span>
              <span class="timeline-item__label">{{ entry.label }}</span>
              <span class="timeline-item__detail">{{ entry.detail }}</span>
            </li>
          </ol>
        </div>
      </div>

      <div
        class="demo__controls"
        :aria-busy="isReady ? undefined : 'true'"
      >
        <h2 class="demo__controls-title">Timing controls</h2>
        <p class="demo__controls-note">
          Adjust the simulated delays before running to see how
          <code>useDelayedLoading</code> reacts to overlapping work.
        </p>

        <div class="demo__controls-grid">
          <div class="control">
            <label for="overlap-loader-delay">
              Loader delay <span>{{ config.loaderDelay }}ms</span>
            </label>
            <input
              id="overlap-loader-delay"
              v-model.number="config.loaderDelay"
              type="range"
              min="0"
              max="1000"
              step="50"
              :disabled="!isReady || isRunning"
            />
          </div>

          <div class="control">
            <label for="overlap-b-start">
              B starts at <span>{{ config.bStartAt }}ms</span>
            </label>
            <input
              id="overlap-b-start"
              v-model.number="config.bStartAt"
              type="range"
              min="50"
              max="1500"
              step="50"
              :disabled="!isReady || isRunning"
            />
          </div>

          <div class="control">
            <label for="overlap-a-fail">
              A fails at <span>{{ config.aFailAt }}ms</span>
            </label>
            <input
              id="overlap-a-fail"
              v-model.number="config.aFailAt"
              type="range"
              min="200"
              max="3000"
              step="100"
              :disabled="!isReady || isRunning"
            />
          </div>

          <div class="control">
            <label for="overlap-b-resolve">
              B resolves at <span>{{ config.bResolveAt }}ms</span>
            </label>
            <input
              id="overlap-b-resolve"
              v-model.number="config.bResolveAt"
              type="range"
              min="400"
              max="5000"
              step="100"
              :disabled="!isReady || isRunning"
            />
          </div>
        </div>
      </div>

      <div class="demo__code">
        <h2 class="demo__section-title">Implementation</h2>
        <CodeBlock :code="exampleCode" language="vue" label="Vue" />
      </div>
    </div>
  </section>
</template>

<style scoped>
.demo {
  display: grid;
  gap: 1.5rem;
  min-width: 0;
}

.demo__workspace {
  display: grid;
  grid-template-columns: minmax(0, 1.35fr) minmax(17rem, 0.75fr);
  overflow: hidden;
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  background: var(--surface);
  box-shadow: var(--shadow);
}

.demo__stage {
  display: grid;
  align-content: start;
  gap: 1.15rem;
  min-width: 0;
  padding: 1.35rem;
}

.demo__toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
}

.demo__toolbar .button:disabled {
  opacity: 0.55;
  cursor: not-allowed;
  transform: none;
}

.demo__metrics {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 0.75rem;
}

.metric {
  display: grid;
  gap: 0.3rem;
  padding: 0.75rem 0.85rem;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--surface-muted);
}

.metric__label {
  color: var(--text-subtle);
  font-size: 0.74rem;
  font-weight: 600;
}

.metric__label code {
  font-family: var(--font-mono);
  font-size: 0.74rem;
}

.metric__value {
  font-family: var(--font-mono);
  font-size: 1.05rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: var(--text);
}

.metric__value--active {
  color: var(--accent-strong);
}

.metric__badge {
  display: inline-flex;
  align-items: center;
  justify-self: start;
  padding: 0.15rem 0.55rem;
  border: 1px solid var(--border);
  border-radius: 999px;
  background: var(--surface);
  color: var(--text-muted);
  font-family: var(--font-mono);
  font-size: 0.72rem;
  font-weight: 600;
}

.metric__badge--pending {
  border-color: var(--accent-border);
  background: var(--accent-soft);
  color: var(--accent-strong);
}

.metric__badge--rejected {
  border-color: color-mix(in srgb, var(--danger) 35%, transparent);
  background: var(--danger-soft);
  color: var(--danger);
}

.metric__badge--resolved {
  border-color: color-mix(in srgb, var(--success) 35%, transparent);
  background: var(--success-soft);
  color: var(--success);
}

.demo__overlay-host {
  border: 1px solid var(--border);
  border-radius: var(--radius);
  overflow: hidden;
  --v-loading-overlay-background: color-mix(in srgb, var(--surface) 82%, transparent);
  --v-loading-color: var(--accent);
  --v-loading-radius: var(--radius);
}

.demo__preview {
  display: grid;
  align-content: center;
  gap: 0.45rem;
  min-height: 7.5rem;
  padding: 1.25rem;
  background:
    radial-gradient(circle at 1px 1px, var(--border) 1px, transparent 0) 0 0 / 20px 20px,
    var(--surface-sunken);
}

.demo__preview-title {
  font-size: 0.92rem;
  font-weight: 700;
  color: var(--text);
}

.demo__preview-copy {
  color: var(--text-muted);
  font-size: 0.84rem;
  line-height: 1.55;
}

.demo__preview-copy code {
  padding: 0.1em 0.3em;
  border-radius: 0.25rem;
  background: var(--surface);
  font-family: var(--font-mono);
  font-size: 0.8em;
}

.demo__error {
  padding: 0.75rem 0.95rem;
  border: 1px solid color-mix(in srgb, var(--danger) 35%, transparent);
  border-radius: var(--radius-sm);
  background: var(--danger-soft);
  color: var(--danger);
  font-size: 0.86rem;
  font-weight: 600;
  line-height: 1.5;
}

.demo__timeline {
  display: grid;
  gap: 0.75rem;
  padding-top: 0.35rem;
  border-top: 1px solid var(--border);
}

.demo__timeline-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
}

.demo__timeline-title {
  color: var(--text-subtle);
  font-family: var(--font-mono);
  font-size: 0.7rem;
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.demo__timeline-empty {
  padding: 0.9rem 1rem;
  border: 1px dashed var(--border-strong);
  border-radius: var(--radius-sm);
  color: var(--text-muted);
  font-size: 0.84rem;
}

.timeline-list {
  display: grid;
  gap: 0.45rem;
}

.timeline-item {
  display: grid;
  grid-template-columns: 4.5rem minmax(7.5rem, auto) minmax(0, 1fr);
  align-items: baseline;
  gap: 0.65rem;
  padding: 0.55rem 0.75rem;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--surface-muted);
  font-size: 0.82rem;
}

.timeline-item--info {
  border-color: var(--accent-border);
  background: var(--accent-soft);
}

.timeline-item--danger {
  border-color: color-mix(in srgb, var(--danger) 35%, transparent);
  background: var(--danger-soft);
}

.timeline-item--success {
  border-color: color-mix(in srgb, var(--success) 35%, transparent);
  background: var(--success-soft);
}

.timeline-item__time {
  font-family: var(--font-mono);
  font-size: 0.76rem;
  font-weight: 650;
  font-variant-numeric: tabular-nums;
  color: var(--text-subtle);
}

.timeline-item__label {
  font-weight: 680;
  color: var(--text);
}

.timeline-item--danger .timeline-item__label {
  color: var(--danger);
}

.timeline-item--success .timeline-item__label {
  color: var(--success);
}

.timeline-item--info .timeline-item__label {
  color: var(--accent-strong);
}

.timeline-item__detail {
  color: var(--text-muted);
  font-size: 0.79rem;
}

.demo__controls {
  display: grid;
  align-content: start;
  gap: 0.9rem;
  min-width: 0;
  padding: 1.35rem;
  border-left: 1px solid var(--border);
  background: var(--surface-muted);
}

.demo__controls-title {
  color: var(--text-subtle);
  font-family: var(--font-mono);
  font-size: 0.7rem;
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.demo__controls-note {
  color: var(--text-muted);
  font-size: 0.82rem;
  line-height: 1.55;
}

.demo__controls-note code {
  padding: 0.1em 0.3em;
  border-radius: 0.25rem;
  background: var(--surface-sunken);
  font-family: var(--font-mono);
  font-size: 0.84em;
}

.demo__controls-grid {
  display: grid;
  gap: 1rem;
}

.control {
  display: grid;
  gap: 0.4rem;
}

.control label {
  display: flex;
  justify-content: space-between;
  gap: 0.5rem;
  color: var(--text-muted);
  font-size: 0.8rem;
  font-weight: 600;
}

.control label span {
  color: var(--text);
  font-family: var(--font-mono);
  font-size: 0.76rem;
  font-variant-numeric: tabular-nums;
}

.control input[type="range"] {
  width: 100%;
  accent-color: var(--accent);
}

.demo__code {
  grid-column: 1 / -1;
  display: grid;
  gap: 0.85rem;
  min-width: 0;
  padding: 1.25rem;
  border-top: 1px solid var(--border);
}

.demo__section-title {
  color: var(--text-subtle);
  font-family: var(--font-mono);
  font-size: 0.7rem;
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

@media (max-width: 56rem) {
  .demo__workspace {
    grid-template-columns: 1fr;
  }

  .demo__controls {
    border-left: 0;
    border-top: 1px solid var(--border);
  }
}

@media (max-width: 40rem) {
  .demo__metrics {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .timeline-item {
    grid-template-columns: 4rem minmax(0, 1fr);
  }

  .timeline-item__detail {
    grid-column: 1 / -1;
  }
}
</style>
