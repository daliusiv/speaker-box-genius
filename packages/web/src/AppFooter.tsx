import { REPO } from "./components.tsx";
import { Logo } from "./Logo.tsx";
import { Brand, Card, Hint, LinkGroup, TextButton } from "./ui/index.ts";
import "./footer.css";

/** The tagline (plan-positioning decision 3): the footer's one description line. */
export const FOOTER_TAGLINE = "Box, crossover and build, validated against WinISD, Hornresp, XSim and VituixCAD. Free, in your browser.";

/**
 * The app's footer, at the end of every screen: a card with the brand block (logo and name, the
 * tagline, the licence lines) and four link columns. Static: it reads nothing from the design.
 * Its layout follows the card's own width (footer.css), not the window's.
 */
export function AppFooter(props: {
  /** The Getting started tips card is open: its link leaves the Help column until it closes. */
  tipsOpen: boolean;
  onShowTips: () => void;
  /** A new bug report carrying this design's link (built on each render). */
  reportUrl: () => string;
}) {
  const version = import.meta.env.VITE_APP_VERSION;
  return (
    <footer className="site-footer" data-ph-capture-attribute-ui_area="footer">
      <Card>
        <div className="footer-body">
          <div className="footer-about">
            <Brand mark={<Logo />}>Speaker Box Genius</Brand>
            <Hint>{FOOTER_TAGLINE}</Hint>
            <Hint size="xs" className="footer-licence">
              <span>Free for non-commercial use.</span>{" "}
              <span>
                For a commercial licence, <a href={`${REPO}/issues`}>contact me on GitHub</a>.
              </span>
            </Hint>
          </div>
          <nav className="footer-nav" aria-label="Site">
            <LinkGroup title="Start here">
              <li><a href="/guides/sealed-vs-ported/">Sealed or ported?</a></li>
              <li><a href="/guides/passive-radiator-box/">Passive radiator box</a></li>
              <li><a href="/guides/port-chuffing/">Port size</a></li>
              <li><a href="/guides/car-subwoofer/">Car subwoofer boxes</a></li>
              <li><a href="/winisd-alternative/">Coming from WinISD</a></li>
            </LinkGroup>
            <LinkGroup title="Learn">
              <li><a href="/guides/">Guides</a></li>
              <li><a href="/drivers/">Drivers</a></li>
              <li><a href="/calculators/">Calculators</a></li>
              <li><a href="/validation/">Validation</a></li>
            </LinkGroup>
            <LinkGroup title="Project">
              <li><a href="/about/">About</a></li>
              <li><a href="/changelog/">Changelog{version ? ` · v${version}` : ""}</a></li>
              <li><a href={REPO}>GitHub</a></li>
              <li><a href={`${REPO}/blob/main/LICENSE`}>Licence</a></li>
              <li><a href="/privacy/">Privacy</a></li>
            </LinkGroup>
            <LinkGroup title="Help">
              {!props.tipsOpen && (
                <li>
                  <TextButton onClick={props.onShowTips}>Getting started tips</TextButton>
                </li>
              )}
              <li>
                <a href={props.reportUrl()} target="_blank" rel="noopener">
                  Report a problem
                </a>
              </li>
              <li><a href={`${REPO}/blob/main/docs/data-sources.md`}>Driver data credits</a></li>
            </LinkGroup>
          </nav>
        </div>
      </Card>
    </footer>
  );
}
