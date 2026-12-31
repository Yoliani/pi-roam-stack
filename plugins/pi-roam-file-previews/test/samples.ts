// Files for the tests and the pictures: made here, nobody's.

/** A PDF of `pages` pages, its page tree as plain text. */
export function pdf(pages: number): string {
	const kids = Array.from({ length: pages }, (_, at) => `${at + 3} 0 R`).join(" ");
	const each = Array.from(
		{ length: pages },
		(_, at) => `${at + 3} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 400] >>\nendobj\n`,
	).join("");
	return `%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [${kids}] /Count ${pages} >>\nendobj\n${each}trailer\n<< /Root 1 0 R >>\n%%EOF\n`;
}

export const NOTES = `# Export

- Read the orders in pages of 500
- Write them as **CSV**
- Mail the file

Kept for a week, then deleted.
`;

export const TABLE = `order,city,total
1001,Bogotá,42.50
1002,Lima,18.00
1003,Quito,96.20
1004,Cusco,7.75
`;

export const CODE = `export async function exportOrders(from: Date) {
	const file = await open("orders.csv");
	for await (const page of orders.after(from, 500)) {
		await file.append(page.map(toRow));
	}
	return file.close();
}
`;

/** Pages and drawings that would say so if anything in them ran. */
export const PAGE = `<!doctype html>
<title>Report</title>
<img src="https://example.com/seen.png" onerror="top.ran = 'page'">
<script>top.ran = parent.ran = window.ran = "page"</script>
`;
export const DRAWING = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200" onload="top.ran = 'svg'">
<script>top.ran = window.ran = "svg"</script>
<image href="https://example.com/seen.png" width="10" height="10"/>
<rect width="320" height="200" fill="#2a78d6"/><circle cx="160" cy="100" r="70" fill="#fff"/></svg>`;
