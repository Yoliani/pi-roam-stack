// Finding a program on a machine by its shell, where a desktop app may have put one of the same name. Text alone: the page's
// contracts import it.

/** A shell function that prints the first program called `$1` on the `PATH` that isn't inside a desktop app. */
export const FIND_OUTSIDE_APPS = [
	"outside() (",
	// A path is somebody's own choice: taken as it is.
	'\tcase "$1" in */*) [ -x "$1" ] && printf "%s\\n" "$1"; exit ;; esac',
	"\tIFS=:",
	"\tfor d in $PATH; do",
	'\t\tf="$d/$1"',
	'\t\t[ -x "$f" ] && [ ! -d "$f" ] || continue',
	'\t\tr="$f"',
	'\t\twhile [ -L "$r" ]; do',
	'\t\t\tl=$(readlink "$r")',
	'\t\t\tcase "$l" in /*) r="$l" ;; *) r="$(dirname "$r")/$l" ;; esac',
	"\t\tdone",
	'\t\tcase "$(cd "$(dirname "$r")" 2>/dev/null && pwd -P)/" in *.app/*) continue ;; esac',
	'\t\tprintf "%s\\n" "$f"',
	"\t\texit 0",
	"\tdone",
	"\texit 1",
	")",
].join("\n");
