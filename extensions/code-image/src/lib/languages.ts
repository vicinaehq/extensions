/**
 * Supported languages: Shiki grammar + display name + filename hints for
 * auto-detection. Grammars are bundled (offline) and registered lazily.
 */
import type { LanguageRegistration } from "shiki/core";
import asm from "@shikijs/langs/asm";
import astro from "@shikijs/langs/astro";
import c from "@shikijs/langs/c";
import clojure from "@shikijs/langs/clojure";
import cmake from "@shikijs/langs/cmake";
import cpp from "@shikijs/langs/cpp";
import csharp from "@shikijs/langs/csharp";
import css from "@shikijs/langs/css";
import dart from "@shikijs/langs/dart";
import diff from "@shikijs/langs/diff";
import dockerfile from "@shikijs/langs/dockerfile";
import elixir from "@shikijs/langs/elixir";
import erlang from "@shikijs/langs/erlang";
import fish from "@shikijs/langs/fish";
import fortran from "@shikijs/langs/fortran-free-form";
import fsharp from "@shikijs/langs/fsharp";
import glsl from "@shikijs/langs/glsl";
import go from "@shikijs/langs/go";
import graphql from "@shikijs/langs/graphql";
import groovy from "@shikijs/langs/groovy";
import haskell from "@shikijs/langs/haskell";
import hcl from "@shikijs/langs/hcl";
import html from "@shikijs/langs/html";
import ini from "@shikijs/langs/ini";
import java from "@shikijs/langs/java";
import javascript from "@shikijs/langs/javascript";
import json from "@shikijs/langs/json";
import jsonc from "@shikijs/langs/jsonc";
import jsx from "@shikijs/langs/jsx";
import julia from "@shikijs/langs/julia";
import kotlin from "@shikijs/langs/kotlin";
import latex from "@shikijs/langs/latex";
import lua from "@shikijs/langs/lua";
import makefile from "@shikijs/langs/makefile";
import markdown from "@shikijs/langs/markdown";
import matlab from "@shikijs/langs/matlab";
import nginx from "@shikijs/langs/nginx";
import nix from "@shikijs/langs/nix";
import objectiveC from "@shikijs/langs/objective-c";
import ocaml from "@shikijs/langs/ocaml";
import perl from "@shikijs/langs/perl";
import php from "@shikijs/langs/php";
import powershell from "@shikijs/langs/powershell";
import prisma from "@shikijs/langs/prisma";
import proto from "@shikijs/langs/proto";
import python from "@shikijs/langs/python";
import r from "@shikijs/langs/r";
import ruby from "@shikijs/langs/ruby";
import rust from "@shikijs/langs/rust";
import scala from "@shikijs/langs/scala";
import scss from "@shikijs/langs/scss";
import shellscript from "@shikijs/langs/shellscript";
import solidity from "@shikijs/langs/solidity";
import sql from "@shikijs/langs/sql";
import svelte from "@shikijs/langs/svelte";
import swift from "@shikijs/langs/swift";
import toml from "@shikijs/langs/toml";
import tsx from "@shikijs/langs/tsx";
import typescript from "@shikijs/langs/typescript";
import vim from "@shikijs/langs/vim";
import vue from "@shikijs/langs/vue";
import wgsl from "@shikijs/langs/wgsl";
import xml from "@shikijs/langs/xml";
import yaml from "@shikijs/langs/yaml";
import zig from "@shikijs/langs/zig";

export const PLAIN_TEXT = "text";
export const AUTO_LANGUAGE = "auto";

export interface LanguageInfo {
	/** Shiki language id. */
	id: string;
	title: string;
	/** Lower-case file extensions (without the dot). */
	extensions?: string[];
	/** Exact (lower-case) file names, e.g. "dockerfile". */
	filenames?: string[];
	grammar?: LanguageRegistration[];
}

const g = (x: unknown) => x as LanguageRegistration[];

export const LANGUAGES: LanguageInfo[] = [
	{ id: "asm", title: "Assembly", extensions: ["asm", "s", "nasm"], grammar: g(asm) },
	{ id: "astro", title: "Astro", extensions: ["astro"], grammar: g(astro) },
	{
		id: "shellscript",
		title: "Bash / Shell",
		extensions: ["sh", "bash", "zsh", "ksh", "command"],
		filenames: [".bashrc", ".zshrc", ".profile", ".bash_profile", ".zprofile", "pkgbuild"],
		grammar: g(shellscript),
	},
	{ id: "c", title: "C", extensions: ["c", "h"], grammar: g(c) },
	{ id: "csharp", title: "C#", extensions: ["cs", "csx"], grammar: g(csharp) },
	{ id: "cpp", title: "C++", extensions: ["cpp", "cc", "cxx", "c++", "hpp", "hh", "hxx", "ino"], grammar: g(cpp) },
	{ id: "clojure", title: "Clojure", extensions: ["clj", "cljs", "cljc", "edn"], grammar: g(clojure) },
	{ id: "cmake", title: "CMake", extensions: ["cmake"], filenames: ["cmakelists.txt"], grammar: g(cmake) },
	{ id: "css", title: "CSS", extensions: ["css"], grammar: g(css) },
	{ id: "dart", title: "Dart", extensions: ["dart"], grammar: g(dart) },
	{ id: "diff", title: "Diff", extensions: ["diff", "patch"], grammar: g(diff) },
	{
		id: "dockerfile",
		title: "Dockerfile",
		extensions: ["dockerfile", "containerfile"],
		filenames: ["dockerfile", "containerfile"],
		grammar: g(dockerfile),
	},
	{ id: "elixir", title: "Elixir", extensions: ["ex", "exs"], grammar: g(elixir) },
	{ id: "erlang", title: "Erlang", extensions: ["erl", "hrl"], grammar: g(erlang) },
	{ id: "fsharp", title: "F#", extensions: ["fs", "fsx", "fsi"], grammar: g(fsharp) },
	{ id: "fish", title: "Fish", extensions: ["fish"], grammar: g(fish) },
	{ id: "fortran-free-form", title: "Fortran", extensions: ["f90", "f95", "f03", "f08"], grammar: g(fortran) },
	{ id: "glsl", title: "GLSL", extensions: ["glsl", "vert", "frag", "geom", "comp"], grammar: g(glsl) },
	{ id: "go", title: "Go", extensions: ["go"], filenames: ["go.mod"], grammar: g(go) },
	{ id: "graphql", title: "GraphQL", extensions: ["graphql", "gql"], grammar: g(graphql) },
	{ id: "groovy", title: "Groovy", extensions: ["groovy", "gradle"], filenames: ["jenkinsfile"], grammar: g(groovy) },
	{ id: "haskell", title: "Haskell", extensions: ["hs", "lhs"], grammar: g(haskell) },
	{ id: "hcl", title: "HCL / Terraform", extensions: ["hcl", "tf", "tfvars"], grammar: g(hcl) },
	{ id: "html", title: "HTML", extensions: ["html", "htm", "xhtml"], grammar: g(html) },
	{ id: "ini", title: "INI", extensions: ["ini", "cfg", "conf", "properties", "desktop"], grammar: g(ini) },
	{ id: "java", title: "Java", extensions: ["java"], grammar: g(java) },
	{ id: "javascript", title: "JavaScript", extensions: ["js", "mjs", "cjs"], grammar: g(javascript) },
	{ id: "json", title: "JSON", extensions: ["json", "geojson", "webmanifest"], grammar: g(json) },
	{
		id: "jsonc",
		title: "JSON with Comments",
		extensions: ["jsonc", "json5"],
		filenames: ["tsconfig.json", "jsconfig.json", ".eslintrc.json", "devcontainer.json"],
		grammar: g(jsonc),
	},
	{ id: "jsx", title: "JSX", extensions: ["jsx"], grammar: g(jsx) },
	{ id: "julia", title: "Julia", extensions: ["jl"], grammar: g(julia) },
	{ id: "kotlin", title: "Kotlin", extensions: ["kt", "kts"], grammar: g(kotlin) },
	{ id: "latex", title: "LaTeX", extensions: ["tex", "sty", "cls", "ltx"], grammar: g(latex) },
	{ id: "lua", title: "Lua", extensions: ["lua"], grammar: g(lua) },
	{ id: "makefile", title: "Makefile", extensions: ["mk", "mak"], filenames: ["makefile", "gnumakefile"], grammar: g(makefile) },
	{ id: "markdown", title: "Markdown", extensions: ["md", "markdown", "mdx"], grammar: g(markdown) },
	{ id: "matlab", title: "MATLAB", grammar: g(matlab) },
	{ id: "nginx", title: "Nginx", filenames: ["nginx.conf"], grammar: g(nginx) },
	{ id: "nix", title: "Nix", extensions: ["nix"], grammar: g(nix) },
	{ id: "objective-c", title: "Objective-C", extensions: ["m", "mm"], grammar: g(objectiveC) },
	{ id: "ocaml", title: "OCaml", extensions: ["ml", "mli"], grammar: g(ocaml) },
	{ id: "perl", title: "Perl", extensions: ["pl", "pm"], grammar: g(perl) },
	{ id: "php", title: "PHP", extensions: ["php", "phtml"], grammar: g(php) },
	{ id: "text", title: "Plain Text", extensions: ["txt", "text", "log"] },
	{ id: "powershell", title: "PowerShell", extensions: ["ps1", "psm1", "psd1"], grammar: g(powershell) },
	{ id: "prisma", title: "Prisma", extensions: ["prisma"], grammar: g(prisma) },
	{ id: "proto", title: "Protocol Buffers", extensions: ["proto"], grammar: g(proto) },
	{ id: "python", title: "Python", extensions: ["py", "pyw", "pyi"], grammar: g(python) },
	{ id: "r", title: "R", extensions: ["r", "rmd"], grammar: g(r) },
	{ id: "ruby", title: "Ruby", extensions: ["rb", "rake", "gemspec"], filenames: ["gemfile", "rakefile"], grammar: g(ruby) },
	{ id: "rust", title: "Rust", extensions: ["rs"], grammar: g(rust) },
	{ id: "scala", title: "Scala", extensions: ["scala", "sc"], grammar: g(scala) },
	{ id: "scss", title: "SCSS", extensions: ["scss"], grammar: g(scss) },
	{ id: "solidity", title: "Solidity", extensions: ["sol"], grammar: g(solidity) },
	{ id: "sql", title: "SQL", extensions: ["sql"], grammar: g(sql) },
	{ id: "svelte", title: "Svelte", extensions: ["svelte"], grammar: g(svelte) },
	{ id: "swift", title: "Swift", extensions: ["swift"], grammar: g(swift) },
	{ id: "toml", title: "TOML", extensions: ["toml"], filenames: ["cargo.lock", "poetry.lock"], grammar: g(toml) },
	{ id: "tsx", title: "TSX", extensions: ["tsx"], grammar: g(tsx) },
	{ id: "typescript", title: "TypeScript", extensions: ["ts", "mts", "cts"], grammar: g(typescript) },
	{ id: "vim", title: "Vim Script", extensions: ["vim"], filenames: [".vimrc", "vimrc"], grammar: g(vim) },
	{ id: "vue", title: "Vue", extensions: ["vue"], grammar: g(vue) },
	{ id: "wgsl", title: "WGSL", extensions: ["wgsl"], grammar: g(wgsl) },
	{ id: "xml", title: "XML", extensions: ["xml", "svg", "plist", "xsd", "xsl", "xaml", "csproj"], grammar: g(xml) },
	{ id: "yaml", title: "YAML", extensions: ["yml", "yaml"], grammar: g(yaml) },
	{ id: "zig", title: "Zig", extensions: ["zig"], grammar: g(zig) },
];

const BY_ID = new Map(LANGUAGES.map((l) => [l.id, l]));

export function getLanguage(id: string): LanguageInfo | undefined {
	return BY_ID.get(id);
}

export function languageTitle(id: string): string {
	return BY_ID.get(id)?.title ?? "Plain Text";
}

/** Map a file name such as "main.rs" or "Dockerfile" to a language id. */
export function languageFromFilename(name: string): string | undefined {
	const base = name.trim().split(/[\\/]/).pop()?.toLowerCase();
	if (!base) return undefined;
	for (const lang of LANGUAGES) if (lang.filenames?.includes(base)) return lang.id;
	if (base.startsWith("dockerfile.") || base.endsWith(".dockerfile")) return "dockerfile";
	const dot = base.lastIndexOf(".");
	if (dot < 0) return undefined;
	const ext = base.slice(dot + 1);
	for (const lang of LANGUAGES) if (lang.extensions?.includes(ext)) return lang.id;
	return undefined;
}
