// Capture once after commit so a retry cannot pick up a different account or timestamp.
function makeReceipt({ boss, clubName, mode, amountInput, vipNoteInput, exchangeCoinInput, projectText, now }) {
    const simpleClubName = clubName.split('·')[0] || clubName;
    const dateStr = `${now.getFullYear()}.${(now.getMonth()+1).toString().padStart(2, '0')}.${now.getDate().toString().padStart(2, '0')}`;
    const timeStr = `${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')}`;
    return Object.freeze({
        clubName, simpleClubName, dateStr, timeStr, vipNoteInput, exchangeCoinInput, projectText,
        name: boss.name,
        coHolder: boss.coHolder,
        total: boss.totalRecharge?.toFixed(0) ?? '',
        recharge: amountInput && mode === 'recharge' ? amountInput : '',
        expense: amountInput && mode !== 'recharge' && projectText ? amountInput : '',
        balance: boss.remaining?.toFixed(0) ?? ''
    });
}

// Every space, emoji, line break and rounding choice in this string is
// part of the clipboard format. Do not trim or auto-format this template.
function formatCard({ clubName, simpleClubName, dateStr, timeStr, vipNoteInput, exchangeCoinInput,
    projectText, name, coHolder, total, recharge, expense, balance }) {
    return `🐾⋆⁺🍥ᨳ ${clubName} ໒꒱⁺⋆🍥🐾
   🍧尊贵的𝐕𝐈𝐏会员：${name}
      🍡共同持卡人：${coHolder}
       👛𝐕𝐈𝐏总充值：${total}
        💒本次充值：${recharge}
        🌷本次消费：${expense}
        🎀消费项目：${projectText}
        🎡剩余金额：${balance}
        🎟️𝐕𝐈𝐏存单：${vipNoteInput}
        💎兑换币：${exchangeCoinInput}
  ━━･❪ ${clubName}专属 ❫ ･━━
     ☪︎感谢𝐕𝐈𝐏会员：${name}
      对 ${simpleClubName} 的支持与厚爱🍧
       ${dateStr}  ${timeStr}
 🍥:;*─═🍧:;*─═🍡:;*─═🍥`;
}
