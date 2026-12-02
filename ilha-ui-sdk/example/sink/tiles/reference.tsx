// Ported from vercel-labs/ui apps/docs/app/sink/tiles/reference.tsx (Apache-2.0). React -> Ilha; behavior and styling unchanged.
import {
  BluetoothIcon,
  SpeakerHighIcon,
  SpeakerLowIcon,
  TextAlignCenterIcon,
  TextAlignLeftIcon,
  TextAlignRightIcon,
  TextBIcon,
  TextItalicIcon,
  TextUnderlineIcon,
  WifiHighIcon,
} from "../icons";
import { atom } from "ilha";
import { Meter, MeterIndicator, MeterTrack } from "../../../src/meter.tsx";
import {
  Slider,
  SliderControl,
  SliderIndicator,
  SliderThumb,
  SliderTrack,
} from "../../../src/slider.tsx";
import { Switch, SwitchThumb } from "../../../src/switch.tsx";
import { Toggle, ToggleGroup } from "../../../src/toggle.tsx";
import { Toolbar, ToolbarSeparator } from "../../../src/toolbar.tsx";
import type { Tile } from "../types";

function Radios() {
  const rows = [
    { label: "Wi-Fi", detail: "Studio 5G", icon: WifiHighIcon, on: true },
    {
      label: "Bluetooth",
      detail: "AirPods Pro",
      icon: BluetoothIcon,
      on: false,
    },
  ];
  return (
    <div class="ref-radios">
      {rows.map(({ label, detail, icon: Icon, on }) => (
        <label key={label} class="ref-radio">
          <span class="ref-radio-icon">
            <Icon weight="fill" size={16} />
          </span>
          <span class="ref-radio-text">
            <span>{label}</span>
            <span class="ref-radio-detail">{detail}</span>
          </span>
          <Switch class="ref-switch" defaultChecked={on}>
            <SwitchThumb class="ref-switch-thumb" />
          </Switch>
        </label>
      ))}
    </div>
  );
}

function Storage() {
  return (
    <div class="ref-storage">
      <p class="ref-storage-lead">Using</p>
      <p class="ref-storage-number">
        14.2<span> GB</span>
      </p>
      <Meter value={71} aria-label="Storage used" class="ref-meter">
        <MeterTrack class="ref-meter-track">
          <MeterIndicator class="ref-meter-fill" />
        </MeterTrack>
      </Meter>
      <p class="ref-storage-of">of 20 GB on your plan</p>
    </div>
  );
}

function Volume() {
  const volume = atom(64);
  return (
    <div class="ref-volume">
      <Slider
        value={volume()}
        onValueChange={(value) => volume.set(value as number)}
        class="ref-slider"
      >
        <SpeakerLowIcon weight="fill" size={16} aria-hidden />
        <SliderControl class="ref-slider-control">
          <SliderTrack class="ref-slider-track">
            <SliderIndicator class="ref-slider-fill" />
            <SliderThumb aria-label="Volume" class="ref-slider-thumb" />
          </SliderTrack>
        </SliderControl>
        <SpeakerHighIcon weight="fill" size={16} aria-hidden />
      </Slider>
      <p class="ref-volume-value">{volume()}%</p>
    </div>
  );
}

function Formatting() {
  const marks = atom<string[]>(["bold"]);
  const align = atom<string[]>(["left"]);
  const style = {
    fontWeight: marks().includes("bold") ? 600 : 400,
    fontStyle: marks().includes("italic") ? "italic" : "normal",
    textDecoration: marks().includes("underline") ? "underline" : "none",
    textAlign: align()[0] as "left" | "center" | "right",
  };
  return (
    <div class="ref-format">
      <Toolbar aria-label="Formatting" class="ref-toolbar">
        <ToggleGroup
          multiple
          aria-label="Text style"
          value={marks()}
          onValueChange={(value) => marks.set(value)}
          class="ref-group"
        >
          <Toggle value="bold" aria-label="Bold" class="ref-tool">
            <TextBIcon weight="bold" size={16} />
          </Toggle>
          <Toggle value="italic" aria-label="Italic" class="ref-tool">
            <TextItalicIcon weight="bold" size={16} />
          </Toggle>
          <Toggle value="underline" aria-label="Underline" class="ref-tool">
            <TextUnderlineIcon weight="bold" size={16} />
          </Toggle>
        </ToggleGroup>
        <ToolbarSeparator class="ref-sep" />
        <ToggleGroup
          aria-label="Alignment"
          value={align()}
          deselectable={false}
          onValueChange={(value) => align.set(value)}
          class="ref-group"
        >
          <Toggle value="left" aria-label="Align left" class="ref-tool">
            <TextAlignLeftIcon weight="bold" size={16} />
          </Toggle>
          <Toggle value="center" aria-label="Align center" class="ref-tool">
            <TextAlignCenterIcon weight="bold" size={16} />
          </Toggle>
          <Toggle value="right" aria-label="Align right" class="ref-tool">
            <TextAlignRightIcon weight="bold" size={16} />
          </Toggle>
        </ToggleGroup>
      </Toolbar>
      <p class="ref-sample" style={style}>
        The quick brown fox
      </p>
    </div>
  );
}

export const tiles: Tile[] = [
  {
    id: "reference-switches",
    title: "Stay connected.",
    blurb: "Switches that slide and submit.",
    Demo: Radios,
  },
  {
    id: "reference-storage",
    title: "Know your quota.",
    blurb: "A meter, not a progress bar.",
    tone: "butter",
    Demo: Storage,
  },
  {
    id: "reference-volume",
    title: "Turn it up.",
    blurb: "Drag, click or use the arrows.",
    tone: "ink",
    Demo: Volume,
  },
  {
    id: "reference-format",
    title: "One tab stop.",
    blurb: "Two toggle groups inside a toolbar.",
    tone: "paper",
    Demo: Formatting,
  },
];
