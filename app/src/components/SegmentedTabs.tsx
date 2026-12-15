"use client";

import styles from "./SegmentedTabs.module.css";

export interface SegmentedTabItem<T extends string> {
  readonly id: T;
  readonly label: string;
  readonly domId?: string;
  readonly controls?: string;
}

interface SegmentedTabsProps<T extends string> {
  readonly items: readonly SegmentedTabItem<T>[];
  readonly value: T;
  readonly onChange: (next: T, direction: "left" | "right") => void;
  readonly ariaLabel: string;
}

export function SegmentedTabs<T extends string>({
  items,
  value,
  onChange,
  ariaLabel,
}: SegmentedTabsProps<T>) {
  const count = Math.max(1, items.length);
  const activeIdx = Math.max(
    0,
    items.findIndex((item) => item.id === value),
  );

  return (
    <div
      className={styles.track}
      style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}
      role="tablist"
      aria-label={ariaLabel}
    >
      <div
        className={styles.thumb}
        aria-hidden="true"
        style={{
          width: `calc((100% - 8px) / ${count})`,
          transform: `translateX(${activeIdx * 100}%)`,
        }}
      />
      {items.map((item, idx) => {
        const active = item.id === value;
        return (
          <button
            key={item.id}
            id={item.domId}
            type="button"
            role="tab"
            aria-selected={active}
            aria-controls={item.controls}
            className={`${styles.tabBtn} ${active ? styles.tabBtnActive : ""}`}
            onClick={() => {
              if (item.id !== value) {
                onChange(item.id, idx > activeIdx ? "right" : "left");
              }
            }}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}
