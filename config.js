/* sechan IELTS — Supabase 연결 설정
 * 브라우저에 그대로 노출되는 공개(publishable) 키입니다.
 * service_role 같은 관리자 키는 절대 넣지 않습니다.
 * sechan-study·sechan-board와 같은 프로젝트를 쓰되, 행은 id='ielts' 하나만 사용합니다.
 */
window.IELTS_CONFIG = {
  url: "https://nrcapjdpjhpvhxrvqbez.supabase.co",
  anonKey: "sb_publishable_72lffFixAD8hWwwvrnWzsQ_a-iXtNFu",
  table: "board_state",
  rowId: "ielts"
};
