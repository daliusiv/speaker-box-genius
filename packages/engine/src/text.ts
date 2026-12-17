/**
 * Text that came from a link, a project file or the database, made safe for one line of a text
 * file: control characters (line breaks above all) become a space, so a name can never start a
 * line of its own in a netlist, an EQ config, an INI file or a CSV; and it is cut to `max`.
 */
export const oneLine = (s: string, max = 120): string =>
  s
    .replace(/[\u0000-\u001f\u007f\u0085\u2028\u2029]+/g, " ")
    .slice(0, max);
