import { Clipboard, LaunchProps, showHUD } from "@vicinae/api";

// order matters: index = offset from U+F1900
const WORDS = `
	a akesi ala alasa ale anpa ante anu awen e en esun ijo ike ilo insa
	jaki jan jelo jo kala kalama kama kasi ken kepeken kili kiwen ko kon kule kulupu
	kute la lape laso lawa len lete li lili linja lipu loje lon luka lukin lupa
	ma mama mani meli mi mije moku moli monsi mu mun musi mute nanpa nasa nasin
	nena ni nimi noka o olin ona open pakala pali palisa pan pana pi pilin pimeja
	pini pipi poka poki pona pu sama seli selo seme sewi sijelo sike sin sina sinpin
	sitelen sona soweli suli suno supa suwi tan taso tawa telo tenpo toki tomo tu unpa
	uta utala walo wan waso wawa weka wile
	namako kin oko kipisi leko monsuta tonsi jasima kijetesantakalu soko meso epiku
	kokosila lanpan n misikeke ku
`
	.trim()
	.split(/\s+/);

type Glyph = {
	char: string;
	noSpaceBefore?: boolean;
	noSpaceAfter?: boolean;
};

const before = (char: string): Glyph => ({ char, noSpaceBefore: true });
const after = (char: string): Glyph => ({ char, noSpaceAfter: true });
const joiner = (char: string): Glyph => ({
	char,
	noSpaceBefore: true,
	noSpaceAfter: true,
});

const GLYPHS = new Map<string, Glyph>([
	// alias: must precede "ale" so that decoding yields "ale"
	["ali", { char: "\u{f1904}" }],
	...WORDS.map((word, i): [string, Glyph] => [
		word,
		{ char: String.fromCodePoint(0xf1900 + i) },
	]),
	["pake", { char: "\u{f19a0}" }],
	["apeja", { char: "\u{f19a1}" }],
	["majuna", { char: "\u{f19a2}" }],
	["powe", { char: "\u{f19a3}" }],
	["su", { char: "\u{f19a6}" }],
	["[", after("\u{f1990}")],
	["]", before("\u{f1991}")],
	["&", joiner("\u200D")],
	["-", joiner("\u{f1995}")],
	["+", joiner("\u{f1996}")],
	["(", joiner("\u{f1997}")],
	[")", before("\u{f1998}")],
	["{", after("\u{f199a}")],
	["}", joiner("\u{f199b}")],
	[".", before(".")],
	[":", before("\u{f199d}")],
	[",", before("\u{f199e}")],
]);

const WORDS_BY_CHAR = new Map(
	[...GLYPHS].map(([word, { char }]) => [char, word]),
);

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const alternation = (keys: Iterable<string>) =>
	[...keys]
		.sort((a, b) => b.length - a.length)
		.map(escapeRegex)
		.join("|");

const isWord = (key: string) => /^[a-z]+$/.test(key);
const words = alternation([...GLYPHS.keys()].filter(isWord));
const symbols = alternation([...GLYPHS.keys()].filter((key) => !isWord(key)));

const TOKEN = new RegExp(
	`((?<!\\p{L})(?:${words})(?!\\p{L})|${symbols}) ?|(${alternation(WORDS_BY_CHAR.keys())})`,
	"gu",
);

function needsSpace(previousChar: string, word: string): boolean {
	const previous = GLYPHS.get(WORDS_BY_CHAR.get(previousChar) ?? "");
	return (
		!!previous && !previous.noSpaceAfter && !GLYPHS.get(word)?.noSpaceBefore
	);
}

export function converter(input: string): string {
	return input.replace(
		TOKEN,
		(_match, latin: string | undefined, char: string, offset: number) => {
			if (latin) return GLYPHS.get(latin)!.char;

			const word = WORDS_BY_CHAR.get(char)!;
			const previousChar =
				Array.from(input.slice(Math.max(0, offset - 2), offset)).pop() ?? "";
			const beforeName =
				!GLYPHS.get(word)?.noSpaceAfter &&
				/^\p{L}/u.test(input.slice(offset + char.length));
			return `${needsSpace(previousChar, word) ? " " : ""}${word}${beforeName ? " " : ""}`;
		},
	);
}

export default async function Command(
	props: LaunchProps<{ arguments: { sentence?: string } }>,
) {
	await Clipboard.copy(converter(props.arguments?.sentence ?? ""));
	await showHUD("copied to clipboard");
}
