import { handleCapRequest } from '@/lib/cap'

export async function GET(request: Request) {
  return handleCapRequest(request)
}
