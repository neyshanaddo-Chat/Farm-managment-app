// Every picture in the app is drawn here as SVG, so it stays sharp, needs no downloads and works offline.
// Idle movement (blink, nod) is CSS only, and styles.css switches it off for people who prefer reduced motion.
import type { ReactNode } from 'react';

// Colours shared by the drawings. Rendered once, by the app shell.
export function ArtDefs() {
  const radial = (id: string, a: string, b: string) => <radialGradient id={id} cx="38%" cy="28%" r="80%"><stop offset="0" stopColor={a} /><stop offset="1" stopColor={b} /></radialGradient>;
  const linear = (id: string, a: string, b: string) => <linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={a} /><stop offset="1" stopColor={b} /></linearGradient>;
  return <svg className="art-defs" width="0" height="0" aria-hidden="true"><defs>
    {radial('gPig', '#ffd3da', '#f494a8')}{radial('gPigSnout', '#ffb3c1', '#ea7590')}{radial('gHen', '#ffe98a', '#f6b92e')}{radial('gGoat', '#f7e4c3', '#d6a566')}
    {radial('gCow', '#ffffff', '#dfe5ea')}{radial('gMuzzle', '#ffd9d6', '#eda6a5')}{radial('gSheep', '#ffffff', '#e2e0d8')}{radial('gPaw', '#6fc08f', '#2E9564')}
    {linear('gLeaf', '#7ed06a', '#2f9a3f')}{linear('gLeafDark', '#4fb552', '#1f7a37')}{radial('gCorn', '#ffe87a', '#f2ac18')}{radial('gBean', '#b4e66f', '#58a82e')}{linear('gRoot', '#b9763f', '#7d4520')}
    {linear('gSky', '#bfe6fb', '#eef9ff')}{linear('gHillFar', '#a8d8b4', '#8fcb98')}{linear('gHillMid', '#9ad45f', '#74bd45')}{linear('gHillNear', '#7cc84a', '#4ea52f')}{linear('gBarn', '#ef5b3f', '#c93a26')}{linear('gClip', '#ffb84a', '#ee8d12')}{linear('gAlert', '#ff6a5c', '#dd2f2a')}
  </defs></svg>;
}

const Pic = ({ children, idle = true }: { children: ReactNode; idle?: boolean }) => <svg className={`pic${idle ? ' idle' : ''}`} viewBox="0 0 120 120" aria-hidden="true" focusable="false">{children}</svg>;
const Eyes = ({ x = 18, y = 56, r = 5.5 }) => <g className="eyes">{[60 - x, 60 + x].map((cx) => <g key={cx}><circle cx={cx} cy={y} r={r} fill="#2b2320" /><circle cx={cx + 1.8} cy={y - 2} r={r * 0.34} fill="#fff" /></g>)}</g>;

const Pig = () => <Pic>
  <path d="M24 42C18 20 26 14 34 17c9 3 16 11 18 18z" fill="url(#gPig)" /><path d="M96 42c6-22-2-28-10-25-9 3-16 11-18 18z" fill="url(#gPig)" />
  <path d="M30 34c-2-9 1-11 4-10 5 2 8 6 10 9z" fill="#ea7590" /><path d="M90 34c2-9-1-11-4-10-5 2-8 6-10 9z" fill="#ea7590" />
  <ellipse cx="60" cy="64" rx="43" ry="40" fill="url(#gPig)" /><circle cx="29" cy="74" r="7" fill="#f7788f" opacity=".45" /><circle cx="91" cy="74" r="7" fill="#f7788f" opacity=".45" />
  <Eyes x={21} y={56} /><ellipse cx="60" cy="74" rx="18" ry="13" fill="url(#gPigSnout)" /><ellipse cx="53.5" cy="74" rx="3.4" ry="5" fill="#a83f58" /><ellipse cx="66.5" cy="74" rx="3.4" ry="5" fill="#a83f58" />
  <path d="M50 91q10 7 20 0" stroke="#b5495f" strokeWidth="3" fill="none" strokeLinecap="round" />
</Pic>;
const Hen = () => <Pic>
  <path d="M48 24c-6-13 6-17 9-8 2-12 15-10 12 1 8-6 14 4 4 11z" fill="#e5392f" /><path d="M24 80C6 72 8 56 18 54c2 10 8 16 14 18z" fill="#f0a91f" />
  <path d="M60 20c24 0 34 18 36 40 3 30-14 46-38 46S20 92 22 66C24 40 38 20 60 20z" fill="url(#gHen)" /><path d="M82 66c14 4 14 22 0 26-9 2-15-5-14-12 1-8 6-15 14-14z" fill="#f0a91f" />
  <Eyes x={15} y={48} r={5} /><path d="M49 57l11-5 11 5-11 11z" fill="#f58220" /><path d="M49 57h22l-11 4z" fill="#d9660f" /><path d="M55 68c-3 9 1 12 5 12s8-3 5-12l-5 2z" fill="#e5392f" />
  <path d="M46 105v9m-6 0h12M72 105v9m-6 0h12" stroke="#f58220" strokeWidth="4" strokeLinecap="round" />
</Pic>;
const Goat = () => <Pic>
  <path d="M44 34C36 16 26 12 18 16c10 4 13 14 16 26z" fill="#8f7d68" /><path d="M76 34c8-18 18-22 26-18-10 4-13 14-16 26z" fill="#8f7d68" />
  <path d="M36 52C18 42 8 50 8 58c8 8 20 8 30 4z" fill="#d6a566" /><path d="M84 52c18-10 28-2 28 6-8 8-20 8-30 4z" fill="#d6a566" />
  <path d="M52 100q8 18 16 0z" fill="#efe2cb" /><path d="M60 28c20 0 28 14 27 30-1 20-10 45-27 45S34 78 33 58c-1-16 7-30 27-30z" fill="url(#gGoat)" />
  <path d="M60 30c8 0 9 14 6 32-1 8-11 8-12 0-3-18-2-32 6-32z" fill="#fff6e6" /><ellipse cx="60" cy="86" rx="17" ry="14" fill="#fff6e6" />
  <Eyes x={17} y={56} /><path d="M53 80q7-5 14 0-3 7-7 7t-7-7z" fill="#7a5640" /><path d="M60 87v4m-8 2q8 5 16 0" stroke="#7a5640" strokeWidth="2.6" fill="none" strokeLinecap="round" />
</Pic>;
const Cow = () => <Pic>
  <path d="M38 28C26 26 24 14 28 8c4 8 12 10 18 12z" fill="#d9c9a8" /><path d="M82 28c12-2 14-14 10-20-4 8-12 10-18 12z" fill="#d9c9a8" />
  <path d="M34 44C18 32 6 38 6 48c6 10 18 12 28 8z" fill="#3c3a3f" /><path d="M86 44c16-12 28-6 28 4-6 10-18 12-28 8z" fill="#3c3a3f" />
  <path d="M60 18c22 0 30 14 29 34-1 24-10 52-29 52S32 76 31 52c-1-20 7-34 29-34z" fill="url(#gCow)" stroke="#cfd6dc" />
  <path d="M34 34c6-10 14-14 20-14 3 14 0 30-8 40-6 5-13 3-14-4-1-8 0-16 2-22z" fill="#3c3a3f" /><path d="M86 36c-4-7-9-11-14-13-2 10 1 22 8 28 6 3 8-4 6-15z" fill="#3c3a3f" />
  <g className="eyes"><circle cx="43" cy="52" r="7" fill="#fff" /><circle cx="43" cy="53" r="5" fill="#2b2320" /><circle cx="45" cy="51" r="1.7" fill="#fff" /><circle cx="77" cy="55" r="5" fill="#2b2320" /><circle cx="79" cy="53" r="1.7" fill="#fff" /></g>
  <ellipse cx="60" cy="86" rx="27" ry="19" fill="url(#gMuzzle)" /><ellipse cx="50" cy="82" rx="3.6" ry="4.6" fill="#a45c5f" /><ellipse cx="70" cy="82" rx="3.6" ry="4.6" fill="#a45c5f" /><path d="M49 94q11 7 22 0" stroke="#a45c5f" strokeWidth="3" fill="none" strokeLinecap="round" />
</Pic>;
const Sheep = () => <Pic>
  {[[34, 42, 17], [52, 30, 18], [72, 30, 18], [88, 44, 17], [90, 66, 17], [30, 66, 17], [40, 86, 16], [80, 86, 16], [60, 60, 32]].map(([x, y, r], i) => <circle key={i} cx={x} cy={y} r={r} fill="url(#gSheep)" />)}
  <path d="M38 56c-12-6-20-2-22 6 6 6 16 6 24 2zM82 56c12-6 20-2 22 6-6 6-16 6-24 2z" fill="#5b5350" /><path d="M60 42c16 0 22 10 21 24-1 16-9 32-21 32S40 82 39 66c-1-14 5-24 21-24z" fill="#8a7f7b" />
  <Eyes x={11} y={64} r={4.6} /><path d="M55 83q5-3 10 0-2 5-5 5t-5-5z" fill="#3a3230" />
</Pic>;
const Paw = () => <Pic idle={false}><g fill="url(#gPaw)"><ellipse cx="33" cy="50" rx="11" ry="15" transform="rotate(-20 33 50)" /><ellipse cx="50" cy="32" rx="11" ry="15" /><ellipse cx="72" cy="32" rx="11" ry="15" /><ellipse cx="88" cy="50" rx="11" ry="15" transform="rotate(20 88 50)" /><path d="M60 56c16 0 30 18 28 32-2 12-16 12-28 10-12 2-26 2-28-10-2-14 12-32 28-32z" /></g></Pic>;

const Maize = () => <Pic>
  <path d="M60 10c15 8 20 30 18 54-1 18-8 30-18 34-10-4-17-16-18-34C40 40 45 18 60 10z" fill="url(#gCorn)" />
  <g fill="#d98a0b" opacity=".38">{[24, 34, 44, 54, 64, 74].flatMap((y, i) => [-12, -4, 4, 12].filter((x) => i || Math.abs(x) < 8).map((x) => <circle key={`${x}/${y}`} cx={60 + x} cy={y} r="2.7" />))}</g>
  <path d="M58 112C28 104 20 76 26 48c16 12 28 32 32 64z" fill="url(#gLeaf)" /><path d="M62 112c30-8 38-36 32-64-16 12-28 32-32 64z" fill="url(#gLeafDark)" /><path d="M32 60c10 12 18 28 25 48M88 60c-10 12-18 28-25 48" stroke="#e1f5cf" strokeWidth="1.8" fill="none" opacity=".7" />
</Pic>;
const Beans = () => <Pic>
  {[[-2, -2], [4, 30]].map(([x, y], i) => <g key={i} transform={`translate(${x} ${y}) rotate(-16 60 50)`}><path d="M12 48c10-20 86-22 98-2-8 26-84 28-98 2z" fill={i ? 'url(#gLeafDark)' : 'url(#gLeaf)'} />{[33, 51, 70, 89].map((cx) => <circle key={cx} cx={cx} cy="47" r="10.5" fill="url(#gBean)" />)}</g>)}
</Pic>;
const Cassava = () => <Pic>
  <path d="M10 46C30 22 70 24 108 34c6 4 4 12-4 14-32 8-66 24-84 18-10-4-14-12-10-20z" fill="url(#gRoot)" /><path d="M30 46q20-12 48-8M36 56q16-8 36-9" stroke="#5d3115" strokeWidth="2.2" fill="none" opacity=".5" strokeLinecap="round" />
  <path d="M22 78c16-20 44-22 62-12 8 8 4 26-10 32-20 8-44 4-52-6-3-5-3-10 0-14z" fill="url(#gRoot)" /><ellipse cx="80" cy="84" rx="17" ry="21" fill="#8a4f26" transform="rotate(14 80 84)" /><ellipse cx="81" cy="84" rx="13.5" ry="17.5" fill="#fff8ea" transform="rotate(14 81 84)" /><circle cx="81" cy="84" r="3" fill="#ead9b8" />
</Pic>;
const Sprout = () => <Pic>
  <path d="M60 110C58 84 60 66 62 52" stroke="#2f8a35" strokeWidth="7" fill="none" strokeLinecap="round" /><path d="M60 64C30 68 14 48 12 22c30-2 50 14 48 42z" fill="url(#gLeaf)" /><path d="M62 54c0-28 18-40 46-40 2 28-14 46-46 40z" fill="url(#gLeafDark)" /><path d="M22 30c16 8 28 18 37 32M98 22C84 28 72 40 63 52" stroke="#e1f5cf" strokeWidth="2.4" fill="none" opacity=".75" strokeLinecap="round" />
</Pic>;

// The owner can add any animal or crop. A type without its own drawing gets the neutral one.
export const AnimalArt = ({ name }: { name?: string }) => {
  const s = (name || '').toLowerCase();
  return /pig|swine|hog/.test(s) ? <Pig /> : /chick|hen|poultry|broiler|layer|fowl/.test(s) ? <Hen /> : /goat/.test(s) ? <Goat /> : /cattle|cow|bull/.test(s) ? <Cow /> : /sheep|lamb/.test(s) ? <Sheep /> : <Paw />;
};
export const CropArt = ({ name }: { name?: string }) => {
  const s = (name || '').toLowerCase();
  return /maize|corn/.test(s) ? <Maize /> : /soy|bean|pea/.test(s) ? <Beans /> : /cassava|yam/.test(s) ? <Cassava /> : <Sprout />;
};
export const AnimalsArt = () => <span className="trio"><Cow /><Pig /><Hen /></span>;

const Barn = ({ x, y, s = 1 }: { x: number; y: number; s?: number }) => <g transform={`translate(${x} ${y}) scale(${s})`}>
  <path d="M0 70V30L14 10 40 0l26 10 14 20v40z" fill="url(#gBarn)" /><path d="M-5 32L12 8 40-3l28 11 17 24" stroke="#7a2a20" strokeWidth="6" fill="none" strokeLinejoin="round" strokeLinecap="round" />
  <rect x="31" y="14" width="18" height="14" rx="2" fill="#fff" /><rect x="34" y="17" width="12" height="8" fill="#7a2a20" /><rect x="22" y="38" width="36" height="32" fill="#fff" /><rect x="25" y="41" width="30" height="29" fill="#c93a26" /><path d="M25 41l30 29M55 41L25 70M40 41v29" stroke="#fff" strokeWidth="3" />
</g>;
const Tree = ({ x, y, s = 1 }: { x: number; y: number; s?: number }) => <g transform={`translate(${x} ${y}) scale(${s})`}><rect x="-3" y="22" width="6" height="22" rx="2" fill="#8a5a34" /><circle cx="-10" cy="14" r="14" fill="#4fa63c" /><circle cx="10" cy="14" r="14" fill="#3f9433" /><circle cx="0" cy="2" r="16" fill="#62b948" /></g>;
export const BarnArt = () => <Pic idle={false}><g transform="translate(14 22) scale(1.15)"><Barn x={0} y={2} /></g></Pic>;

// A painted farm view. `variant` only moves the barn and trees so cards differ; it says nothing about the real farm.
// `side` keeps everything on the right, leaving room for the greeting.
export function Landscape({ variant = 0, barn = true, side = false }: { variant?: number; barn?: boolean; side?: boolean }) {
  const v = variant % 4, at = [[60, 52, 0.95], [250, 56, 0.8], [130, 60, 0.75], [205, 48, 1]][v];
  return <svg className="landscape" viewBox="0 0 400 150" preserveAspectRatio="xMidYMax slice" aria-hidden="true" focusable="false">
    <rect width="400" height="150" fill="url(#gSky)" /><g fill="#fff" opacity=".9"><ellipse cx={90 + v * 40} cy="26" rx="26" ry="7" /><ellipse cx={108 + v * 40} cy="21" rx="16" ry="8" /><ellipse cx={310 - v * 30} cy="36" rx="22" ry="6" /></g>
    <path d="M0 92Q60 48 130 78T270 66T400 82V150H0z" fill="#8fc3d8" opacity=".55" /><path d="M0 98Q90 66 190 92T400 84V150H0z" fill="url(#gHillFar)" /><path d="M0 108Q110 84 220 106T400 98V150H0z" fill="url(#gHillMid)" />
    {side ? <><Tree x={248} y={76} s={0.75} /><Tree x={372} y={70} s={1} /><Barn x={280} y={60} s={0.85} /></> : <>
    <Tree x={v % 2 ? 60 : 330} y={66} s={1.05} /><Tree x={v % 2 ? 100 : 372} y={72} s={0.8} />{barn && <Barn x={at[0]} y={at[1]} s={at[2]} />}<Tree x={v % 2 ? 350 : 20} y={74} s={0.9} /></>}
    <path d="M0 126Q120 104 240 122T400 116V150H0z" fill="url(#gHillNear)" /><path d="M0 138q100-20 200-8t200-8M0 148q120-16 220-6t180-8" stroke="#a8dd6c" strokeWidth="3" fill="none" opacity=".7" />
  </svg>;
}
export const ClipboardArt = () => <Pic idle={false}><rect x="22" y="20" width="76" height="88" rx="12" fill="url(#gClip)" /><rect x="32" y="32" width="56" height="66" rx="6" fill="#fff" /><rect x="42" y="11" width="36" height="20" rx="8" fill="#d97a08" /><path d="M44 66l12 12 22-25" stroke="#ee8d12" strokeWidth="8" fill="none" strokeLinecap="round" strokeLinejoin="round" /></Pic>;
export const AlertArt = () => <Pic idle={false}><path d="M60 14c5 0 8 3 10 6l40 70c5 9 0 16-9 16H19c-9 0-14-7-9-16l40-70c2-3 5-6 10-6z" fill="url(#gAlert)" /><path d="M60 44v28" stroke="#fff" strokeWidth="10" strokeLinecap="round" /><circle cx="60" cy="89" r="6" fill="#fff" /></Pic>;
export const MoreArt = () => <Pic idle={false}><g fill="#5d6a62">{[26, 60, 94].flatMap((x) => [42, 78].map((y) => <rect key={`${x}/${y}`} x={x - 12} y={y - 12} width="24" height="24" rx="7" />))}</g></Pic>;
export const LayersArt = () => <Pic idle={false}><path d="M60 62l46 22-46 22-46-22z" fill="#1f7a37" /><path d="M60 42l46 22-46 22-46-22z" fill="#3fae53" /><path d="M60 22l46 22-46 22-46-22z" fill="#6fd07c" /></Pic>;
export const PeopleArt = () => <Pic idle={false}><circle cx="82" cy="44" r="15" fill="#7db4ee" /><path d="M58 98c0-22 10-34 24-34s26 12 26 34z" fill="#7db4ee" /><circle cx="46" cy="38" r="19" fill="#2f7fd6" /><path d="M12 102c0-26 14-40 34-40s34 14 34 40z" fill="#2f7fd6" /></Pic>;
export const ReportArt = () => <Pic idle={false}><rect x="18" y="62" width="20" height="42" rx="6" fill="#7ed06a" /><rect x="50" y="38" width="20" height="66" rx="6" fill="#2E9564" /><rect x="82" y="18" width="20" height="86" rx="6" fill="#176B45" /></Pic>;
