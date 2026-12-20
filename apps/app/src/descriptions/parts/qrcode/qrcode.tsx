import { QrCode } from "../../../../../../packages/kit/src/parts/qrcode/qrcode";
import { QrCode as Scan } from "../../../kit/qr-code";
import { drawn } from "../drawing";

export const DrawnQrCode = drawn(QrCode, ({ props }) => (
  <Scan text={props.text} label={props.label} />
));
