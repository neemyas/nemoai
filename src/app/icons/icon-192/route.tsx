import { appIconResponse } from '@/lib/app-icon';


export function GET() {
  return appIconResponse(192, false);
}
