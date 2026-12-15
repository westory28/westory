import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";

export interface WeplayRankingSelectOption {
  value: string;
  label: string;
  /** Options with the same group are listed under its name. */
  group?: string;
}

/**
 * The ranking's pickers. A native <select> opens the browser's own list, which
 * ignores the game's rotated fullscreen and comes up sideways on a phone; this
 * list is drawn inside the ranking dialog, so it turns with the game.
 */
export default function WeplayRankingSelect({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: readonly WeplayRankingSelectOption[];
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [place, setPlace] = useState<{ up: boolean; max: number } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const id = useId();
  const selectedIndex = Math.max(
    0,
    options.findIndex((option) => option.value === value),
  );
  const selected = options[selectedIndex];
  const optionId = (index: number) => `${id}-option-${index}`;

  const show = () => {
    setActive(selectedIndex);
    setPlace(null);
    setOpen(true);
  };
  const hide = (focus = true) => {
    setOpen(false);
    if (focus) button.current?.focus({ preventScroll: true });
  };
  const choose = (index: number) => {
    const option = options[index];
    if (option && option.value !== value) onChange(option.value);
    hide();
  };

  // A press anywhere else closes the list.
  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) hide(false);
    };
    document.addEventListener("pointerdown", away, true);
    return () => document.removeEventListener("pointerdown", away, true);
  }, [open]);

  // Open below the button, or above it when the dialog has more room there.
  // Layout offsets, not screen rectangles, so a rotated game measures the same.
  useLayoutEffect(() => {
    if (!open || !root.current || !list.current) return;
    const dialog = root.current.closest<HTMLElement>(".weplay-ranking-dialog");
    let top = 0;
    let node: HTMLElement | null = root.current;
    while (node && node !== dialog) {
      top += node.offsetTop;
      node = node.offsetParent as HTMLElement | null;
    }
    const needed = list.current.scrollHeight;
    if (!dialog || node !== dialog) {
      setPlace({ up: false, max: 280 });
    } else {
      const below = dialog.clientHeight - top - root.current.offsetHeight - 12;
      const above = top - 12;
      const up = below < Math.min(needed, 160) && above > below;
      setPlace({ up, max: Math.max(96, up ? above : below) });
    }
  }, [open]);
  // Focus once placed: a hidden list cannot take focus.
  useEffect(() => {
    if (open && place) list.current?.focus({ preventScroll: true });
  }, [open, place]);

  // Keep the active option in view, scrolling only the list.
  useEffect(() => {
    if (!open || !list.current) return;
    const option = list.current.querySelector<HTMLElement>(
      `[id="${optionId(active)}"]`,
    );
    if (!option) return;
    const box = list.current;
    if (option.offsetTop < box.scrollTop) box.scrollTop = option.offsetTop;
    else if (option.offsetTop + option.offsetHeight > box.scrollTop + box.clientHeight)
      box.scrollTop = option.offsetTop + option.offsetHeight - box.clientHeight;
  }, [open, active, place]);

  const onButtonKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (["ArrowDown", "ArrowUp", "Enter", " "].includes(event.key)) {
      event.preventDefault();
      show();
    }
  };
  const onListKey = (event: KeyboardEvent<HTMLUListElement>) => {
    const last = options.length - 1;
    switch (event.key) {
      case "ArrowDown":
        setActive((index) => Math.min(last, index + 1));
        break;
      case "ArrowUp":
        setActive((index) => Math.max(0, index - 1));
        break;
      case "Home":
        setActive(0);
        break;
      case "End":
        setActive(last);
        break;
      case "Enter":
      case " ":
        choose(active);
        break;
      case "Escape":
        // Closes the list only, not the ranking around it.
        event.stopPropagation();
        hide();
        break;
      case "Tab":
        hide();
        break;
      default:
        return;
    }
    event.preventDefault();
  };

  // Ungrouped options first, then each group under its name.
  const sections: { group?: string; items: number[] }[] = [];
  options.forEach((option, index) => {
    const current = sections.at(-1);
    if (current && current.group === option.group) current.items.push(index);
    else sections.push({ group: option.group, items: [index] });
  });
  const renderOption = (index: number) => {
    const option = options[index];
    return (
      <li
        key={option.value}
        id={optionId(index)}
        role="option"
        aria-selected={index === selectedIndex}
        className={`weplay-ranking-select-option${index === active ? " is-active" : ""}`}
        onPointerMove={() => setActive(index)}
        onClick={() => choose(index)}
      >
        {option.label}
      </li>
    );
  };

  return (
    <div ref={root} className="weplay-ranking-select">
      <button
        ref={button}
        type="button"
        className="weplay-ranking-select-button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? `${id}-list` : undefined}
        aria-label={`${label}: ${selected?.label ?? ""}`}
        onClick={() => (open ? hide() : show())}
        onKeyDown={onButtonKey}
      >
        <span>{selected?.label}</span>
        <svg viewBox="0 0 12 8" aria-hidden="true" fill="none">
          <path
            d="m1 1.5 5 5 5-5"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>
      {open && (
        <ul
          ref={list}
          id={`${id}-list`}
          className={`weplay-ranking-select-list${place?.up ? " is-up" : ""}`}
          role="listbox"
          tabIndex={-1}
          aria-label={label}
          aria-activedescendant={optionId(active)}
          style={{
            maxHeight: place ? `${place.max}px` : undefined,
            visibility: place ? undefined : "hidden",
          }}
          onKeyDown={onListKey}
        >
          {sections.map((section, sectionIndex) =>
            section.group ? (
              <li
                key={`group-${sectionIndex}`}
                role="group"
                aria-labelledby={`${id}-group-${sectionIndex}`}
              >
                <span
                  id={`${id}-group-${sectionIndex}`}
                  className="weplay-ranking-select-group"
                >
                  {section.group}
                </span>
                <ul role="none">{section.items.map(renderOption)}</ul>
              </li>
            ) : (
              section.items.map(renderOption)
            ),
          )}
        </ul>
      )}
    </div>
  );
}
