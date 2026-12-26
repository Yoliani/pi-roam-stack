// Loaded into a session's worker (`node --import`): brings its TLS connections to the test's `fakeProvider`.
import net from "node:net";
import tls from "node:tls";

const port = Number(process.env.VOICE_FAKE_PORT);
if (port)
	tls.connect = () => {
		const socket = net.connect(port, "127.0.0.1");
		socket.once("connect", () => socket.emit("secureConnect"));
		return socket;
	};
