// Whether a form's field asks for something nobody should type into a chat. What is typed here becomes a message in the
// transcript, so such a field is never shown. The words are those of the languages an agent is likely to write in; it
// catches a careless form, not one that means to deceive.

const SECRET = [
	/pass ?(word|phrase|code)s?\b/,
	/\b(pwd|passwd|pin|cvv|cvc|cvv2|otp|2fa|mfa|totp)\b/,
	/\b(api|secret|private|access|encryption|recovery|licen[cs]e|ssh|signing) ?keys?\b/,
	/\b(access|auth\w*|bearer|api|refresh|session|bot|personal|github|gitlab|npm|slack) ?tokens?\b/,
	/^tokens?$/,
	/\bsecrets?\b/,
	/\bcredentials?\b/,
	/\b(recovery|backup|verification|security|one time|login|sign in|sms) ?codes?\b/,
	/\b(seed|recovery|mnemonic) ?(phrase|words)\b/,
	/\b(credit|debit)? ?card (number|no)\b/,
	// Spanish
	/\bcontrasenas?\b/,
	/(?<!\bpalabras? )\bclaves?\b/,
	/\bcredencial(es)?\b/,
	/\bsecretos?\b/,
	/\bfrase (semilla|de recuperacion)\b/,
	/\bcodigos? (de )?(verificacion|seguridad|recuperacion|acceso|un solo uso|sms)\b/,
	/\bnumero de (la )?tarjeta\b/,
	// German, French, Portuguese, Italian
	/passwor|kennwort|\bgeheim/,
	/\bmots? de passe\b/,
	/\bsenhas?\b/,
	/\bparola d ordine\b/,
	/密码|密碼|パスワード|비밀번호|парол/,
];

export function asksSecret(...words: readonly string[]): boolean {
	return words.some((each) => {
		const plain = each
			.normalize("NFKD")
			.replace(/\p{M}+/gu, "")
			// apiKey, API_KEY and api-key read alike.
			.replace(/([a-z])([A-Z])/g, "$1 $2")
			.toLowerCase()
			.replace(/[\s_\-.:/'’*?()]+/g, " ")
			.trim();
		return SECRET.some((secret) => secret.test(plain) || secret.test(each.toLowerCase()));
	});
}
