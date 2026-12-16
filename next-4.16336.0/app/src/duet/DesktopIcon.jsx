import light from "./icon.svg";
import dark from "./icon-dark.svg";

export function DesktopIcon() {
  return <>
    <link rel="icon" type="image/svg+xml" media="(prefers-color-scheme: light)" href={light} />
    <link rel="icon" type="image/svg+xml" media="(prefers-color-scheme: dark)" href={dark} />
  </>;
}
