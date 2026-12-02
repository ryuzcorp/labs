// Ported from vercel-labs/ui apps/docs/app/sink/tiles/bento/filter.tsx (Apache-2.0). React -> Ilha; behavior and styling unchanged.
import { atom } from "ilha";
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "../../src/segmented-control.tsx";
import { XIcon } from "./icons";

type Props = {
  selected: string[];
  onSelectedChange: (names: string[]) => void;
  mode: "any" | "all";
  onModeChange: (mode: "any" | "all") => void;
  shown: number;
};

export function Filter(props: Props) {
  const { selected, mode, shown, onSelectedChange, onModeChange } = props;
  const names = atom(selected);
  // Clearing keeps the last names on the bar while it slides away.
  if (selected.length && selected !== names()) {
    const next = selected;
    queueMicrotask(() => {
      names.set(next);
    });
  }
  return (
    <section
      class="filter"
      aria-label="Filters"
      data-open={selected.length ? "" : undefined}
      inert={!selected.length}
    >
      <p class="filter-count" aria-live="polite">
        {selected.length ? `${shown} ${shown === 1 ? "tile" : "tiles"}` : ""}
      </p>
      <ul class="filter-names">
        {names().map((name) => (
          <li key={name}>
            <button
              type="button"
              class="filter-name"
              aria-label={`Remove ${name}`}
              onclick={() =>
                onSelectedChange(selected.filter((other) => other !== name))
              }
            >
              {name}
              <XIcon size={11} weight="bold" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
      {selected.length > 1 && (
        <SegmentedControl
          class="filter-mode"
          aria-label="Match"
          value={mode}
          onValueChange={(value) => value && onModeChange(value)}
        >
          <SegmentedControlIndicator class="filter-mode-indicator" />
          <SegmentedControlItem value="any">Any</SegmentedControlItem>
          <SegmentedControlItem value="all">All</SegmentedControlItem>
        </SegmentedControl>
      )}
      <button
        type="button"
        class="filter-clear"
        onclick={() => onSelectedChange([])}
      >
        Clear filters
      </button>
    </section>
  );
}
