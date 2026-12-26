'use strict';
let reviewHost;
exports.activate = async context => {
    require('./pdf_viewer').activate(context, require('vscode'));
    require('./quick_actions').activate(context);
    try {reviewHost = await require('./review_host_bridge').activate(context);}
    catch (error) {require('vscode').window.showErrorMessage('审核宿主登记失败，外置状态的受控源码写入不可用：' + error.message);}
    await require('./setup').activate(context);
    require('./menu_commands').activate(context);
    require('./extension').activate(context);
    require('./backup').activate(context);
    require('./navigation').activate(context);
    require('./chktex_actions').activate(context);
    require('./questions').activate(context);
    const roles = require('./document_roles').activate(context);
    require('./library_review').register(require('vscode'), context);
    const mcp = require('./mcp_setup').activate(context);
    require('./updates').activate(context);
    const writing = require('./writing').activate(context, undefined, mcp.ready);
    const pdf = require('./pdf_navigation').activate(context);
    const inline = require('./inline_review').activate(context);
    require('./pdf_viewer').get(require('vscode')).bindReview(inline.pdfReview,inline.warmPDFPages,inline.watchPDFTranslations,inline.closedPDFItems);
    if (reviewHost) context.subscriptions.push({dispose:reviewHost.onHeaderSettled(root => inline.headerSettled(root))});
    // Register every command before background discovery or a notification can wait.
    Promise.all([roles.ready, mcp.ready, writing.ready, pdf.ready]).catch(error => {
        require('vscode').window.showErrorMessage('TeXScholar 初始化未完成：' + error.message);
    });
    return inline;
};
exports.deactivate = async () => {if (reviewHost) await reviewHost.close();};
