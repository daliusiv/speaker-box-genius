/**
 * The format number of the public driver database (db/index.json and db/<brand>.json). The site
 * build writes it into index.json; the MCP server and headless library refuse a higher one, so an
 * installed copy never misreads a database whose shape changed after it was released. Raise it
 * only when an older reader would get a file wrong; adding optional fields doesn't need it.
 * An index without the field (written before the number existed) is format 1.
 */
export const DB_FORMAT = 1;
