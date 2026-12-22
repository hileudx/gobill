import { json } from '@/lib/server/auth';
export async function GET() {
  return json({success:true,message:'GoBill Next.js API aktif'});
}
