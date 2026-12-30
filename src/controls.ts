import { DEFAULT_VIEW, type View } from "./link";

let uid = 0;

/** Builds the picture controls. The laptop and the display both show this same panel. */
export function viewControls(root: HTMLElement, onChange: (v: View) => void) {
  let view: View = { ...DEFAULT_VIEW };
  const sync: (() => void)[] = [];
  const change = (patch: Partial<View>) => {
    view = { ...view, ...patch };
    sync.forEach((f) => f());
    onChange(view);
  };

  const choice = <K extends "fit" | "rotate">(key: K, label: string, options: [View[K], string][]) => {
    const set = document.createElement("fieldset");
    set.className = "seg";
    const legend = document.createElement("legend");
    legend.textContent = label;
    const row = document.createElement("div");
    const name = `view-${key}-${uid++}`;
    for (const [value, text] of options) {
      const l = document.createElement("label");
      const input = document.createElement("input");
      input.type = "radio";
      input.name = name;
      input.addEventListener("change", () => change({ [key]: value } as Partial<View>));
      sync.push(() => (input.checked = view[key] === value));
      const span = document.createElement("span");
      span.textContent = text;
      l.append(input, span);
      row.append(l);
    }
    set.append(legend, row);
    root.append(set);
  };

  const slider = (key: "zoom" | "brightness" | "contrast" | "volume", label: string, min: number, max: number) => {
    const l = document.createElement("label");
    l.className = "slider";
    const text = document.createElement("span");
    text.textContent = label;
    const out = document.createElement("output");
    const input = document.createElement("input");
    input.type = "range";
    input.min = String(min);
    input.max = String(max);
    input.step = "5";
    input.addEventListener("input", () => change({ [key]: Number(input.value) }));
    sync.push(() => {
      input.value = String(view[key]);
      out.textContent = `${view[key]}%`;
    });
    l.append(text, out, input);
    root.append(l);
  };

  const toggle = (key: "flip" | "stats", label: string) => {
    const l = document.createElement("label");
    l.className = "check";
    const input = document.createElement("input");
    input.type = "checkbox";
    input.addEventListener("change", () => change({ [key]: input.checked }));
    sync.push(() => (input.checked = view[key]));
    l.append(input, document.createTextNode(label));
    root.append(l);
  };

  choice("fit", "Fit", [["contain", "Whole picture"], ["cover", "Fill, crop edges"], ["fill", "Stretch"], ["actual", "Actual size"]]);
  choice("rotate", "Rotate", [[0, "0°"], [90, "90°"], [180, "180°"], [270, "270°"]]);
  slider("zoom", "Zoom", 50, 300);
  slider("brightness", "Brightness", 30, 170);
  slider("contrast", "Contrast", 50, 150);
  slider("volume", "Volume", 0, 100);
  toggle("flip", "Flip left to right");
  toggle("stats", "Show connection stats on the display");

  const reset = document.createElement("button");
  reset.type = "button";
  reset.className = "quiet";
  reset.textContent = "Reset picture";
  reset.addEventListener("click", () => change({ ...DEFAULT_VIEW }));
  root.append(reset);

  sync.forEach((f) => f());
  return (v: View) => {
    view = v;
    sync.forEach((f) => f());
  };
}
