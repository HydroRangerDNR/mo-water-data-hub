// The three page shapes. The same two window rules are written in css/site.css; change them together.
//   stage  wide enough for the words to stand beside the drawing (laptops, desktops, and both at 125 or 150 percent zoom)
//   phone  one narrow column
//   anything else is a tablet: parts stacked, two side by side
const STAGE = matchMedia("(min-width: 900px) and (orientation: landscape)"), PHONE = matchMedia("(max-width: 700px)");
export const isStage = () => STAGE.matches;
export const isPhone = () => PHONE.matches;
/** Turns a stylesheet on or off at once. (Switching a link with "disabled" makes the browser fetch it again, which shows an unstyled page for a moment.) */
export const turnCss = (link, on) => { link.media = on ? "all" : "not all"; };
/** The browser tab's title for a screen of Plate 8: "This site | Plate 8. Drawdown (draft) | Missouri Water Data Hub". No name gives the plate's own title. */
export const plateTitle = (screenName) => `${screenName ? screenName + " | " : ""}Plate 8. Drawdown (draft) | Missouri Water Data Hub`;
