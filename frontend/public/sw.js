self.addEventListener('push',event=>{
  let data={title:'VIVID',body:'You have a new reminder.',url:'/'}
  try{if(event.data)data={...data,...event.data.json()}}catch{}
  event.waitUntil(self.registration.showNotification(data.title||'VIVID',{
    body:data.body||'You have a new reminder.',
    icon:'/favicon.png',
    badge:'/favicon.png',
    tag:data.tag||data.id||'vivid-notification',
    data:{url:data.url||'/'},
    renotify:false
  }))
})
self.addEventListener('notificationclick',event=>{
  event.notification.close()
  const target=new URL(event.notification.data?.url||'/',self.location.origin).href
  event.waitUntil(clients.matchAll({type:'window',includeUncontrolled:true}).then(list=>{
    const existing=list.find(client=>client.url.startsWith(self.location.origin))
    if(existing){existing.navigate(target);return existing.focus()}
    return clients.openWindow(target)
  }))
})
