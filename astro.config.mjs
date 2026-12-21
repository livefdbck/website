// @ts-check
import { defineConfig } from 'astro/config';

// 사이트 주소 설정
// - 지금은 무료 주소 https://livefdbck.github.io/website/ 를 씁니다.
// - 나중에 도메인을 사면 site 를 'https://내도메인.com' 으로, base 를 '/' 로 바꾸면 됩니다.
export default defineConfig({
  site: 'https://livefdbck.github.io',
  base: '/website',
  trailingSlash: 'always',
});
