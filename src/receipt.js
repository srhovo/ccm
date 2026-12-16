// Every space, emoji, line break and rounding choice in this string is
// part of the clipboard format. Do not trim or auto-format this template.
function formatCard({ boss, clubName, mode, amountInput, vipNoteInput, exchangeCoinInput, projectText, now }) {
    const simpleClubName = clubName.split('·')[0] || clubName;
    const dateStr = `${now.getFullYear()}.${(now.getMonth()+1).toString().padStart(2, '0')}.${now.getDate().toString().padStart(2, '0')}`;
    const timeStr = `${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')}`;
    return `🐾⋆⁺🍥ᨳ ${clubName} ໒꒱⁺⋆🍥🐾
   🍧尊贵的𝐕𝐈𝐏会员：${boss.name}
      🍡共同持卡人：${boss.coHolder}
       👛𝐕𝐈𝐏总充值：${boss.totalRecharge.toFixed(0)}
        💒本次充值：${amountInput && mode === 'recharge' ? amountInput : ''}
        🌷本次消费：${amountInput && mode !== 'recharge' && projectText ? amountInput : ''}
        🎀消费项目：${projectText}
        🎡剩余金额：${boss.remaining.toFixed(0)}
        🎟️𝐕𝐈𝐏存单：${vipNoteInput}
        💎兑换币：${exchangeCoinInput}
  ━━･❪ ${clubName}专属 ❫ ･━━
     ☪︎感谢𝐕𝐈𝐏会员：${boss.name}
      对 ${simpleClubName} 的支持与厚爱🍧
       ${dateStr}  ${timeStr}
 🍥:;*─═🍧:;*─═🍡:;*─═🍥`;
}
