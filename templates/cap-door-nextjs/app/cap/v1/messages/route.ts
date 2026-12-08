import { handleCapRequest } from '@/lib/cap'

export async function GET(request: Request) {
  return handleCapRequest(request)
}

export async function POST(request: Request) {
  return handleCapRequest(request)
}
